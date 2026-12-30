import type { Ctx } from "@/lib/context";
import { json, type Db } from "@/adapters/db";
import { LlmError } from "@/adapters/llm";
import { addDays, brussels, weekday } from "@/lib/time";
import { describePhoto, generateAngles, generateLesson, generateThemes, localThemes, reviseLesson, type Angle } from "./generation";
import { getLesson, lessonsBetween, replaceContent } from "./lessons";
import { getSettings } from "./settings";
import { UserError } from "./sessions";
import { withIds } from "@/lib/lesson";
import { tag } from "@/lib/text";
import * as msg from "./messages";

export type JobType = "themes" | "plan" | "lesson" | "revise" | "photo";
type Job = { id: number; type: JobType; payload: any; attempts: number };
const MAX_ATTEMPTS = 6;

export async function enqueue(db: Db, now: Date, type: JobType, payload: object, uniqueKey?: string) {
  const [r] = await db.q<{ id: number }>(
    `insert into jobs (type, payload, unique_key, run_after, created_at) values ($1, $2::text::jsonb, $3, $4, $4)
     on conflict (unique_key) do nothing returning id`, [type, json(payload), uniqueKey ?? null, now]);
  return r?.id ?? null;
}

/** Une seule tâche à la fois dans toute l'app : c'est ce qui respecte la limite gratuite de l'IA. */
async function claim(ctx: Ctx): Promise<Job | null> {
  const now = ctx.now();
  return ctx.db.tx(async (db) => {
    await db.q("insert into once (key, created_at) values ('verrou:jobs', $1) on conflict (key) do update set created_at = excluded.created_at", [now]);
    const [j] = await db.q<Job>(
      `update jobs set status = 'running', attempts = attempts + 1, locked_until = $2
       where id = (select id from jobs
         where (status = 'queued' and run_after <= $1) or (status = 'running' and locked_until < $1)
         order by run_after, id limit 1)
       and not exists (select 1 from jobs where status = 'running' and locked_until >= $1)
       returning id, type, payload, attempts`, [now, new Date(now.getTime() + 6 * 60_000)]);
    return j ?? null;
  });
}

export async function runJobs(ctx: Ctx, budgetMs = 60_000): Promise<number> {
  const start = Date.now();
  let n = 0;
  while (Date.now() - start < budgetMs) {
    const job = await claim(ctx);
    if (!job) break;
    n++;
    try {
      if (job.attempts > MAX_ATTEMPTS) throw new LlmError("config", "Trop d'essais interrompus");
      await handlers[job.type](ctx, job);
      await ctx.db.q("update jobs set status = 'done', locked_until = null, last_error = null where id = $1", [job.id]);
      if (job.type === "lesson") await finishWeek(ctx, job.payload.weekId);
    } catch (e) {
      const stop = await failed(ctx, job, e);
      if (stop) break;
    }
  }
  return n;
}

/** Renvoie true s'il faut laisser souffler l'IA (limite atteinte ou panne). */
async function failed(ctx: Ctx, job: Job, e: unknown): Promise<boolean> {
  const text = e instanceof Error ? e.message : String(e);
  const kind = e instanceof LlmError ? e.kind : e instanceof UserError ? "config" : "unavailable";
  const giveUp = kind === "config" || job.attempts >= MAX_ATTEMPTS || (kind === "invalid" && job.attempts >= 2);
  console.error(`[tâche ${job.id} ${job.type}] essai ${job.attempts} : ${text}`);
  if (giveUp) {
    await ctx.db.q("update jobs set status = 'failed', locked_until = null, last_error = $2 where id = $1", [job.id, text]);
    if (job.type !== "photo") await notify(ctx, msg.jobFailed(job.id, job.type, job.payload, text));
    if (job.type === "lesson") await finishWeek(ctx, job.payload.weekId);
    return false;
  }
  const back = e instanceof LlmError ? e.retryAfterMs : 0;
  const delay = Math.max(back, Math.min(60, 2 ** job.attempts) * 60_000);
  const next = new Date(ctx.now().getTime() + delay);
  await ctx.db.q("update jobs set status = 'queued', locked_until = null, run_after = $2, last_error = $3 where id = $1", [job.id, next, text]);
  return kind !== "invalid";
}

async function notify(ctx: Ctx, m: msg.Message) {
  try { await ctx.telegram.send(ctx.config.adminId, m.text, m.keyboard); }
  catch (e) { console.error("[telegram] message admin non envoyé :", e instanceof Error ? e.message : e); }
}

const handlers: Record<JobType, (ctx: Ctx, job: Job) => Promise<void>> = {
  async themes(ctx, job) {
    const { weekStart, again } = job.payload as { weekStart: string; again?: boolean };
    const { level } = await getSettings(ctx);
    // L'IA est facultative ici : dès la première panne, on propose les idées brutes.
    const proposals = await generateThemes(ctx, level).catch(async (e) => {
      console.error("[thèmes] IA indisponible, proposition locale :", e instanceof Error ? e.message : e);
      return localThemes(ctx);
    });
    const [w] = await ctx.db.q<{ id: number }>(
      `insert into weeks (start_date, proposals, created_at) values ($1::text::date, $2::text::jsonb, $3)
       on conflict (start_date) do update set proposals = excluded.proposals, status = 'proposed' where weeks.status <> 'generating'
       returning id`, [weekStart, json(proposals), ctx.now()]);
    if (!w) return;
    const m = msg.themes(w.id, weekStart, proposals, Boolean(again));
    await ctx.telegram.send(ctx.config.adminId, m.text, m.keyboard);
  },

  async plan(ctx, job) {
    const week = await getWeek(ctx.db, job.payload.weekId);
    const { level } = await getSettings(ctx);
    const dates = await freeDates(ctx, week.start_date);
    if (!dates.length) {
      await ctx.db.q("update weeks set status = 'ready' where id = $1", [week.id]);
      throw new UserError("Plus aucun jour libre cette semaine-là.");
    }
    const angles = await generateAngles(ctx, week.theme!, dates, week.idea_ids, level);
    await ctx.db.tx(async (db) => {
      await db.q("update weeks set angles = $2::text::jsonb where id = $1", [week.id, json(angles)]);
      await db.q("update ideas set used_at = $2 where id = any(select jsonb_array_elements_text($1::text::jsonb)::int)", [json(week.idea_ids), ctx.now()]);
      for (const [index, a] of angles.entries()) await enqueue(db, ctx.now(), "lesson", { weekId: week.id, date: a.date, index }, `lecon:${week.id}:${a.date}:${job.id}`);
    });
  },

  async lesson(ctx, job) {
    const { weekId, date, index } = job.payload;
    const week = await getWeek(ctx.db, weekId);
    const angle = week.angles.find((a) => a.date === date);
    if (!angle || date <= brussels(ctx.now()).date) return; // la date est passée pendant une panne : la révision a pris le relais
    if ((await lessonsBetween(ctx.db, date, date)).length) return;
    const { level } = await getSettings(ctx);
    const lesson = await generateLesson(ctx, { theme: week.theme!, angle, others: week.angles.filter((a) => a !== angle).map((a) => a.title), ideaIds: week.idea_ids, level, index });
    await ctx.db.tx(async (db) => {
      await db.q(
        `insert into lessons (week_id, date, content, created_at, updated_at) values ($1, $2::text::date, $3::text::jsonb, $4, $4)
         on conflict (date, kind) do nothing`, [weekId, date, json(withIds(lesson, `s${weekId}-${date}`)), ctx.now()]);
      // Les mots demandés et réellement présents ne seront plus imposés.
      const all = JSON.stringify(lesson).toLowerCase();
      for (const w of await db.q<{ id: number; nl: string }>("select id, nl from words where used_at is null"))
        if (all.includes(w.nl.toLowerCase())) await db.q("update words set used_at = $2 where id = $1", [w.id, ctx.now()]);
    });
  },

  async revise(ctx, job) {
    const { lessonId, feedback, applied } = job.payload;
    // Si seul l'envoi Telegram avait échoué, on ne corrige pas une deuxième fois.
    if (!applied) {
      const l = await getLesson(ctx.db, lessonId);
      const [w] = l.week_id ? await ctx.db.q<{ idea_ids: number[] }>("select idea_ids from weeks where id = $1", [l.week_id]) : [];
      const next = await reviseLesson(ctx, l.content, feedback, w?.idea_ids ?? []);
      await replaceContent(ctx, lessonId, next, "draft");
      await ctx.db.q("update jobs set payload = payload || '{\"applied\": true}'::jsonb where id = $1", [job.id]);
    }
    const m = msg.lessonPreview(ctx.config.appUrl, await getLesson(ctx.db, lessonId), "✨ Leçon corrigée", { keepJobId: job.id });
    await ctx.telegram.send(ctx.config.adminId, m.text, m.keyboard);
  },

  async photo(ctx, job) {
    const [m] = await ctx.db.q<{ id: number; path: string; mime: string; body: string }>(
      "select m.id, m.path, m.mime, coalesce(i.body, '') as body from media m left join ideas i on i.media_id = m.id where m.id = $1", [job.payload.mediaId]);
    if (!m) return;
    const description = await describePhoto(ctx, await ctx.storage.get(m.path), m.mime, m.body);
    await ctx.db.q("update media set description = $2 where id = $1", [m.id, description]);
  },
};

export type Week = { id: number; start_date: string; theme: string | null; status: string; proposals: any[]; idea_ids: number[]; angles: Angle[] };
export async function getWeek(db: Db, id: number): Promise<Week> {
  const [w] = await db.q<Week>("select * from weeks where id = $1", [id]);
  if (!w) throw new UserError("Semaine introuvable.");
  return w;
}

/** Jours de la semaine encore à venir et sans leçon. */
export async function freeDates(ctx: Ctx, weekStart: string): Promise<string[]> {
  const today = brussels(ctx.now()).date;
  const taken = new Set((await lessonsBetween(ctx.db, weekStart, addDays(weekStart, 6))).map((l) => l.date));
  return Array.from({ length: 7 }, (_, i) => addDays(weekStart, i)).filter((d) => d > today && !taken.has(d));
}

export async function chooseTheme(ctx: Ctx, weekId: number, index: number, titleTag: string): Promise<string> {
  return ctx.db.tx(async (db) => {
    const [w] = await db.q<Week>("select * from weeks where id = $1 for update", [weekId]);
    const t = w?.proposals[index];
    if (!w || !t) throw new UserError("Proposition introuvable.");
    if (tag(t.title) !== titleTag) throw new UserError("Ces thèmes ont été remplacés. Choisis dans le dernier message.");
    if (w.status !== "proposed") throw new UserError(`Le thème « ${w.theme} » est déjà choisi.`);
    await db.q("update weeks set theme = $2, idea_ids = $3::text::jsonb, status = 'generating' where id = $1", [weekId, t.title, json(t.ideaIds)]);
    await enqueue(db, ctx.now(), "plan", { weekId });
    return t.title as string;
  });
}

/** Quand la dernière leçon est écrite (ou abandonnée), l'admin reçoit la semaine. */
async function finishWeek(ctx: Ctx, weekId: number) {
  const [r] = await ctx.db.q<{ n: number }>(
    "select count(*)::int as n from jobs where type = 'lesson' and status in ('queued','running') and (payload->>'weekId')::int = $1", [weekId]);
  if (r!.n) return;
  await ctx.db.q("update weeks set status = 'ready' where id = $1", [weekId]);
  const w = await getWeek(ctx.db, weekId);
  const m = msg.week(ctx.config.appUrl, w.start_date, w.theme, await lessonsBetween(ctx.db, w.start_date, addDays(w.start_date, 6)), "🍊 La semaine est prête !", ctx.now());
  await notify(ctx, m);
}

export const isSunday = (date: string) => weekday(date) === 7;
