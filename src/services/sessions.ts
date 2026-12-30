import type { Ctx } from "@/lib/context";
import { json, type Db } from "@/adapters/db";
import { addDays, brussels } from "@/lib/time";
import { withIds, type Answer, type Exercise, type Lesson } from "@/lib/lesson";
import { grade, shuffled, type Grade } from "@/lib/grading";
import { advanceError, pickWarmup, recordError } from "./errors";
import { getSettings } from "./settings";
import fallback from "@/content/secours.json";

export type Item = { exercise: Exercise; errorId: number | null };
export type Session = { date: string; lesson_id: number; items: Item[]; completed_at: Date | null; content: Lesson; kind: "theme" | "review" };

export class UserError extends Error {}

export async function getSession(db: Db, date: string): Promise<Session | null> {
  const [s] = await db.q<Session>(
    `select s.date, s.lesson_id, s.items, s.completed_at, l.content, l.kind
     from sessions s join lessons l on l.id = s.lesson_id where s.date = $1::text::date`, [date]);
  return s ?? null;
}

/**
 * Séance du jour. Créée une seule fois puis figée.
 * Avant l'heure d'envoi, seule une leçon validée peut s'ouvrir ; après, on passe à la révision.
 */
export async function ensureSession(ctx: Ctx, date: string, opts: { force?: boolean } = {}): Promise<Session | null> {
  const existing = await getSession(ctx.db, date);
  if (existing) return existing;
  const settings = await getSettings(ctx);
  const canFallback = opts.force || brussels(ctx.now()).time >= settings.sendTime;
  await ctx.db.tx(async (db) => {
    // Verrou : pas de validation ni de double création pendant la bascule.
    await db.q("insert into once (key, created_at) values ($1, $2) on conflict (key) do update set created_at = excluded.created_at", [`verrou:${date}`, ctx.now()]);
    if ((await db.q("select 1 from sessions where date = $1::text::date", [date])).length) return;
    let [lesson] = await db.q<{ id: number; content: Lesson }>(
      "select id, content from lessons where date = $1::text::date and kind = 'theme' and status = 'approved' for update", [date]);
    if (!lesson) {
      if (!canFallback) return;
      await db.q("update lessons set status = 'missed', updated_at = $2 where date = $1::text::date and kind = 'theme' and status = 'draft'", [date, ctx.now()]);
      const content = await buildReview(db, date, settings.level);
      [lesson] = await db.q<{ id: number; content: Lesson }>(
        `insert into lessons (date, kind, status, content, created_at, updated_at)
         values ($1::text::date, 'review', 'approved', $2::text::jsonb, $3, $3)
         on conflict (date, kind) do update set updated_at = excluded.updated_at returning id, content`, [date, json(content), ctx.now()]);
    }
    const warm = await pickWarmup(db, date);
    const warmIds = new Set(warm.map((w) => w.exercise_id));
    const items: Item[] = [
      ...warm.map((w) => ({ exercise: w.exercise, errorId: w.id })),
      ...lesson!.content.exercises.filter((e) => !warmIds.has(e.id)).map((exercise) => ({ exercise, errorId: null })),
    ].slice(0, 15);
    await db.q("insert into sessions (date, lesson_id, items, created_at) values ($1::text::date, $2, $3::text::jsonb, $4)",
      [date, lesson!.id, json(items), ctx.now()]);
  });
  return getSession(ctx.db, date);
}

/** Révision sans IA : exercices déjà vus (les ratés d'abord), complétés par la leçon de secours. */
export async function buildReview(db: Db, date: string, level: Lesson["level"]): Promise<Lesson> {
  const due = new Set((await pickWarmup(db, date)).map((e) => e.exercise_id));
  const past = await db.q<{ items: Item[]; title: string; vocabulary: Lesson["vocabulary"] }>(
    `select s.items, l.content->>'title' as title, l.content->'vocabulary' as vocabulary
     from sessions s join lessons l on l.id = s.lesson_id
     where s.date < $1::text::date and s.date >= $2::text::date order by s.date desc`, [date, addDays(date, -45)]);
  const wrong = new Set((await db.q<{ exercise_id: string }>("select exercise_id from errors where status <> 'reported'")).map((r) => r.exercise_id));
  const reported = new Set((await db.q<{ exercise_id: string }>("select exercise_id from errors where status = 'reported'")).map((r) => r.exercise_id));
  const seen = new Map<string, Exercise>();
  for (const p of past) for (const i of p.items) seen.set(i.exercise.id, i.exercise);
  const spare = withIds(fallback as Lesson, "secours").exercises;
  const pool = shuffled([...seen.values()].filter((e) => !e.id.startsWith("secours")), date)
    .sort((a, b) => Number(wrong.has(b.id)) - Number(wrong.has(a.id)));
  const exercises: Exercise[] = [];
  for (const e of [...pool, ...shuffled(spare, date)]) {
    if (exercises.length >= 10) break;
    if (!due.has(e.id) && !reported.has(e.id) && !exercises.some((x) => x.id === e.id)) exercises.push(e);
  }
  const vocabulary = past.flatMap((p) => p.vocabulary).filter((v, i, a) => a.findIndex((w) => w.nl === v.nl) === i);
  return {
    title: past.length ? "Révision surprise" : fallback.title,
    intro: past.length ? "Pas de nouveauté aujourd'hui : on consolide ce que tu as déjà vu. C'est comme ça que ça rentre !" : fallback.intro,
    level,
    vocabulary: vocabulary.length >= 3 ? shuffled(vocabulary, date).slice(0, 8) : fallback.vocabulary,
    exercises: shuffled(exercises, date + "ordre"),
  };
}

export async function submitAnswer(ctx: Ctx, date: string, idx: number, answer: Answer): Promise<Grade & { done: boolean }> {
  const today = brussels(ctx.now()).date;
  // Tolérance d'un jour : une séance commencée avant minuit peut se terminer après.
  if (date !== today && date !== addDays(today, -1)) throw new UserError("Cette leçon n'est plus ouverte.");
  return ctx.db.tx(async (db) => {
    await db.q("select 1 from sessions where date = $1::text::date for update", [date]);
    const s = await getSession(db, date);
    const item = s?.items[idx];
    if (!s || !item) throw new UserError("Exercice introuvable.");
    const g = grade(item.exercise, answer);
    const inserted = await db.q(
      `insert into attempts (session_date, idx, exercise_id, type, focus, answer, correct, created_at)
       values ($1::text::date, $2, $3, $4, $5, $6::text::jsonb, $7, $8) on conflict (session_date, idx) do nothing returning id`,
      [date, idx, item.exercise.id, item.exercise.type, item.exercise.focus, json(answer), g.correct, ctx.now()]);
    if (inserted.length) {
      if (!g.correct) await recordError(db, item.exercise, date);
      else if (item.errorId !== null) await advanceError(db, item.errorId, date);
    }
    const [c] = await db.q<{ n: number }>("select count(*)::int as n from attempts where session_date = $1::text::date", [date]);
    const done = c!.n >= s.items.length;
    if (done) await db.q("update sessions set completed_at = coalesce(completed_at, $2) where date = $1::text::date", [date, ctx.now()]);
    return { ...g, done };
  });
}

/** Jours de suite terminés. Un jour sans séance créée (panne de l'app) ne casse pas la flamme. */
export async function getStreak(db: Db, today: string): Promise<{ streak: number; doneToday: boolean }> {
  const rows = await db.q<{ date: string; done: boolean }>(
    "select date, completed_at is not null as done from sessions where date <= $1::text::date order by date desc", [today]);
  const doneToday = rows[0]?.date === today && rows[0].done;
  let streak = 0;
  for (const r of rows) {
    if (r.done) streak++;
    else if (r.date !== today) break;
  }
  return { streak, doneToday: Boolean(doneToday) };
}

export async function reportExercise(ctx: Ctx, date: string, idx: number, comment: string): Promise<{ id: number; exercise: Exercise }> {
  const s = await getSession(ctx.db, date);
  const item = s?.items[idx];
  if (!item) throw new UserError("Exercice introuvable.");
  return ctx.db.tx(async (db) => {
    const [r] = await db.q<{ id: number }>(
      "insert into reports (session_date, exercise, comment, created_at) values ($1::text::date, $2::text::jsonb, $3, $4) returning id",
      [date, json(item.exercise), comment, ctx.now()]);
    // Un exercice signalé ne revient plus dans les reprises.
    await db.q("update errors set status = 'reported' where exercise_id = $1", [item.exercise.id]);
    return { id: r!.id, exercise: item.exercise };
  });
}
