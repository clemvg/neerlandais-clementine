import { z } from "zod";
import type { Ctx } from "./context";
import { mediaUrl, type Role } from "./auth";
import { addDays, brussels, mondayOf } from "./time";
import { mediaIdOf } from "./images";
import { answerSchema, lessonSchema, type Exercise } from "./lesson";
import { ensureSession, getSession, getStreak, reportExercise, submitAnswer, UserError } from "@/services/sessions";
import { getSettings, saveSettings, settingsSchema } from "@/services/settings";
import { addIdea, addRemark, addWord, removeIdea } from "@/services/ideas";
import { approveAll, approveLesson, getLesson, lessonsBetween, replaceContent, requestRevision, undoContent, versionOf } from "@/services/lessons";
import { getProgress } from "@/services/progress";
import * as msg from "@/services/messages";

type Action<S extends z.ZodType, R> = { roles: Role[]; input: S; run: (ctx: Ctx, input: z.infer<S>, role: Role) => Promise<R> };
const action = <S extends z.ZodType, R>(roles: Role[], input: S, run: Action<S, R>["run"]) => ({ roles, input, run });

const none = z.object({}).strict();
const id = z.object({ id: z.number().int().positive() }).strict();
const version = z.string().max(20);
const day = z.string().regex(/^\d{4}-\d\d-\d\d$/);
const S: Role[] = ["student"], A: Role[] = ["admin"], ALL: Role[] = ["student", "admin"];
const todayOf = (ctx: Ctx) => brussels(ctx.now()).date;

/** Liens signés des photos citées dans des exercices. */
function mediaMap(ctx: Ctx, exercises: Exercise[]) {
  const out: Record<string, string> = {};
  for (const e of exercises) if (e.type === "match") for (const p of e.pairs) {
    const m = mediaIdOf(p.image);
    if (m) out[p.image] = mediaUrl(ctx.config, m, ctx.now());
  }
  return out;
}

export const actions = {
  me: action(ALL, none, async (ctx, _i, role) => ({ role, name: ctx.config.studentName })),

  home: action(S, none, async (ctx) => {
    const today = todayOf(ctx);
    const settings = await getSettings(ctx);
    const session = await ensureSession(ctx, today);
    const start = mondayOf(today);
    const rows = await ctx.db.q<{ date: string; done: boolean }>(
      "select date, completed_at is not null as done from sessions where date between $1::text::date and $2::text::date", [start, addDays(start, 6)]);
    const [n] = await ctx.db.q<{ n: number }>("select count(*)::int as n from attempts where session_date = $1::text::date", [today]);
    return {
      ...(await getStreak(ctx.db, today)), name: ctx.config.studentName, sendTime: settings.sendTime,
      week: Array.from({ length: 7 }, (_, i) => {
        const date = addDays(start, i);
        return { date, done: rows.some((r) => r.date === date && r.done), today: date === today, past: date < today };
      }),
      lesson: session && { title: session.content.title, intro: session.content.intro, count: session.items.length, answered: n!.n, review: session.kind === "review" },
    };
  }),

  session: action(S, none, async (ctx) => {
    const today = todayOf(ctx);
    const s = await ensureSession(ctx, today);
    if (!s) return null;
    const answered = await ctx.db.q<{ idx: number; correct: boolean }>("select idx, correct from attempts where session_date = $1::text::date order by idx", [today]);
    return {
      date: s.date, title: s.content.title, intro: s.content.intro, vocabulary: s.content.vocabulary,
      items: s.items.map((i) => ({ exercise: i.exercise, warmup: i.errorId !== null })), answered,
      media: mediaMap(ctx, s.items.map((i) => i.exercise)),
    };
  }),
  answer: action(S, z.object({ date: day, idx: z.number().int().min(0).max(30), answer: answerSchema }).strict(), async (ctx, i) => {
    const g = await submitAnswer(ctx, i.date, i.idx, i.answer);
    return { correct: g.correct, done: g.done, streak: g.done ? (await getStreak(ctx.db, todayOf(ctx))).streak : null };
  }),
  report: action(S, z.object({ date: day, idx: z.number().int().min(0).max(30), comment: z.string().trim().max(500) }).strict(), async (ctx, i) => {
    const today = todayOf(ctx);
    if (i.date !== today && i.date !== addDays(today, -1)) throw new UserError("Cette leçon n'est plus ouverte.");
    if (!(await getSession(ctx.db, i.date))) throw new UserError("Leçon introuvable.");
    const r = await reportExercise(ctx, i.date, i.idx, i.comment);
    const m = msg.report(r.id, ctx.config.studentName, r.exercise, i.comment);
    // Le signalement est déjà enregistré : une panne de Telegram ne doit pas l'annuler.
    await ctx.telegram.send(ctx.config.adminId, m.text, m.keyboard).catch(() => {});
    return true;
  }),

  wishes: action(S, none, (ctx) => ctx.db.q<{ id: number; category: string; body: string; used: boolean }>(
    "select id, category, body, used_at is not null as used from ideas where author = 'student' order by id desc limit 100")),
  "wishes.add": action(S, z.object({ category: z.enum(["theme", "mot", "situation"]), body: z.string().trim().min(1).max(300) }).strict(),
    async (ctx, i) => { await addIdea(ctx, "student", i.body, i.category); return true; }),
  "wishes.remove": action(S, id, async (ctx, i) => { await removeIdea(ctx, i.id, "student"); return true; }),

  settings: action(ALL, none, (ctx) => getSettings(ctx)),
  "settings.student": action(S, settingsSchema.pick({ level: true, sendTime: true, reminderTime: true }).partial().strict(), (ctx, i) => saveSettings(ctx, i)),
  "settings.admin": action(A, settingsSchema.partial().strict(), (ctx, i) => saveSettings(ctx, i)),

  "admin.lessons": action(A, none, async (ctx) => {
    const today = todayOf(ctx);
    const lessons = await lessonsBetween(ctx.db, addDays(today, -7), addDays(today, 21));
    const sent = new Set((await ctx.db.q<{ date: string }>("select date from sessions where date >= $1::text::date", [addDays(today, -7)])).map((s) => s.date));
    const themes = await ctx.db.q<{ id: number; theme: string | null; status: string }>("select id, theme, status from weeks where start_date >= $1::text::date order by start_date", [addDays(today, -14)]);
    return {
      today, seenAt: ctx.now().getTime(), generating: themes.filter((w) => w.status === "generating").map((w) => w.theme),
      lessons: lessons.map((l) => ({ id: l.id, date: l.date, title: l.content.title, status: l.status, locked: sent.has(l.date), theme: themes.find((w) => w.id === l.week_id)?.theme ?? null })),
    };
  }),
  "admin.lesson": action(A, id, async (ctx, i) => {
    const l = await getLesson(ctx.db, i.id);
    return { id: l.id, version: versionOf(l), date: l.date, status: l.status, content: l.content, canUndo: Boolean(l.previous_content), locked: Boolean(await getSession(ctx.db, l.date)), media: mediaMap(ctx, l.content.exercises) };
  }),
  "admin.save": action(A, z.object({ id: z.number().int().positive(), version, content: lessonSchema }).strict(), async (ctx, i) => {
    const wanted = [...new Set(i.content.exercises.flatMap((e) => e.type === "match" ? e.pairs.map((p) => mediaIdOf(p.image)).filter((x) => x !== null) : []))];
    for (const m of wanted) if (!(await ctx.db.q("select 1 from media where id = $1 and mime like 'image/%'", [m])).length) throw new UserError(`La photo media:${m} n'existe pas.`);
    await replaceContent(ctx, i.id, i.content, "keep", i.version); return true;
  }),
  "admin.approve": action(A, id.extend({ version }), async (ctx, i) => { await approveLesson(ctx, i.id, i.version); return true; }),
  "admin.approveAll": action(A, z.object({ seenAt: z.number().int() }).strict(), (ctx, i) => approveAll(ctx, addDays(todayOf(ctx), 1), addDays(todayOf(ctx), 21), i.seenAt)),
  "admin.undo": action(A, id, async (ctx, i) => { await undoContent(ctx, i.id); return true; }),
  "admin.revise": action(A, z.object({ id: z.number().int().positive(), feedback: z.string().trim().min(3).max(2000) }).strict(), async (ctx, i) => {
    await requestRevision(ctx, i.id, i.feedback);
    return true;
  }),

  "admin.ideas": action(A, none, async (ctx) => (await ctx.db.q<{ id: number; author: string; category: string; body: string; used: boolean; media_id: number | null; mime: string | null; description: string | null }>(
    `select i.id, i.author, i.category, i.body, i.used_at is not null as used, i.media_id, m.mime, m.description
     from ideas i left join media m on m.id = i.media_id order by i.used_at is not null, i.id desc limit 100`))
    .map((i) => ({ ...i, url: i.media_id ? mediaUrl(ctx.config, i.media_id, ctx.now()) : null }))),
  "admin.ideas.add": action(A, z.object({ body: z.string().trim().min(1).max(1000) }).strict(), async (ctx, i) => { await addIdea(ctx, "admin", i.body); return true; }),
  "admin.ideas.remove": action(A, id, async (ctx, i) => { await removeIdea(ctx, i.id); return true; }),

  "admin.notes": action(A, none, async (ctx) => ({
    remarks: await ctx.db.q<{ id: number; body: string }>("select id, body from remarks order by id desc limit 100"),
    words: await ctx.db.q<{ id: number; nl: string; fr: string; used: boolean }>("select id, nl, fr, used_at is not null as used from words order by id desc limit 200"),
  })),
  "admin.word.add": action(A, z.object({ nl: z.string().trim().min(1).max(80), fr: z.string().trim().max(120) }).strict(), async (ctx, i) => { await addWord(ctx, `${i.nl.replaceAll("=", " ")}=${i.fr}`); return true; }),
  "admin.word.remove": action(A, id, async (ctx, i) => { await ctx.db.q("delete from words where id = $1", [i.id]); return true; }),
  "admin.remark.add": action(A, z.object({ body: z.string().trim().min(3).max(500) }).strict(), async (ctx, i) => { await addRemark(ctx, i.body); return true; }),
  "admin.remark.remove": action(A, id, async (ctx, i) => { await ctx.db.q("delete from remarks where id = $1", [i.id]); return true; }),

  "admin.progress": action(A, none, async (ctx) => ({
    ...(await getProgress(ctx.db, todayOf(ctx))),
    reports: await ctx.db.q<{ id: number; date: string; exercise: Exercise; comment: string }>("select id, session_date as date, exercise, comment from reports where not handled order by id desc limit 50"),
  })),
  "admin.report.done": action(A, id, async (ctx, i) => { await ctx.db.q("update reports set handled = true where id = $1", [i.id]); return true; }),
};

export type Actions = typeof actions;
export type ActionName = keyof Actions;
export type Output<K extends ActionName> = Awaited<ReturnType<Actions[K]["run"]>>;
export type Input<K extends ActionName> = z.input<Actions[K]["input"]>;
/** Actions qui déposent une tâche IA à exécuter juste après la réponse. */
export const STARTS_JOB = new Set<ActionName>(["admin.revise"]);
