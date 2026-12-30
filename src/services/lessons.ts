import type { Ctx } from "@/lib/context";
import { json, type Db } from "@/adapters/db";
import { withIds, type Lesson } from "@/lib/lesson";
import { UserError } from "./sessions";
import { enqueue } from "./jobs";

export type LessonRow = {
  id: number; week_id: number | null; date: string; kind: "theme" | "review"; status: "draft" | "approved" | "missed";
  content: Lesson; previous_content: Lesson | null; updated_at: Date;
};

export async function getLesson(db: Db, id: number): Promise<LessonRow> {
  const [l] = await db.q<LessonRow>("select * from lessons where id = $1", [id]);
  if (!l) throw new UserError("Leçon introuvable.");
  return l;
}
export async function lessonOn(db: Db, date: string): Promise<LessonRow | null> {
  const [l] = await db.q<LessonRow>("select * from lessons where date = $1::text::date and kind = 'theme'", [date]);
  return l ?? null;
}
export async function lessonsBetween(db: Db, from: string, to: string): Promise<LessonRow[]> {
  return db.q<LessonRow>("select * from lessons where kind = 'theme' and date between $1::text::date and $2::text::date order by date", [from, to]);
}

/** Change à chaque modification : un bouton ou une page périmés ne valident jamais un contenu non relu. */
export const versionOf = (l: Pick<LessonRow, "updated_at">) => new Date(l.updated_at).getTime().toString(36);
function checkVersion(l: LessonRow, version?: string) {
  if (version !== undefined && version !== versionOf(l)) throw new UserError("La leçon a changé entre-temps. Rouvre-la avant de continuer.");
}

/** Une leçon déjà partie est figée. Même verrou que ensureSession pour éviter la course à l'heure d'envoi. */
async function locked<T>(ctx: Ctx, id: number, fn: (db: Db, l: LessonRow) => Promise<T>): Promise<T> {
  return ctx.db.tx(async (db) => {
    const { date } = await getLesson(db, id);
    await db.q("insert into once (key, created_at) values ($1, $2) on conflict (key) do update set created_at = excluded.created_at", [`verrou:${date}`, ctx.now()]);
    const l = await getLesson(db, id);
    if ((await db.q("select 1 from sessions where date = $1::text::date", [l.date])).length)
      throw new UserError("Trop tard : la séance de ce jour est déjà partie.");
    return fn(db, l);
  });
}

export const approveLesson = (ctx: Ctx, id: number, version?: string) => locked(ctx, id, async (db, l) => {
  checkVersion(l, version);
  await db.q("update lessons set status = 'approved', updated_at = $2 where id = $1", [id, ctx.now()]);
  return l;
});

/** `seenAt` = moment où la liste a été affichée : ce qui a changé depuis reste à relire. */
export async function approveAll(ctx: Ctx, from: string, to: string, seenAt: number): Promise<{ approved: number; skipped: number }> {
  const drafts = (await lessonsBetween(ctx.db, from, to)).filter((l) => l.status === "draft");
  let approved = 0;
  for (const l of drafts) {
    if (new Date(l.updated_at).getTime() > seenAt) continue;
    await approveLesson(ctx, l.id, versionOf(l)).then(() => approved++, (e) => { if (!(e instanceof UserError)) throw e; });
  }
  return { approved, skipped: drafts.length - approved };
}

/** Demande de correction : la leçon repasse tout de suite « à valider », même si l'IA tarde ou échoue. */
export const requestRevision = (ctx: Ctx, id: number, feedback: string) => locked(ctx, id, async (db) => {
  await db.q("update lessons set status = 'draft', updated_at = $2 where id = $1", [id, ctx.now()]);
  await enqueue(db, ctx.now(), "revise", { lessonId: id, feedback });
});

/** Enregistre un nouveau contenu. Toute modification par l'IA repasse en « à valider ». */
export const replaceContent = (ctx: Ctx, id: number, content: Lesson, status: "draft" | "keep", seen?: string) => locked(ctx, id, async (db, l) => {
  checkVersion(l, seen);
  const version = `l${id}v${ctx.now().getTime().toString(36)}`;
  await db.q(
    `update lessons set previous_content = content, content = $2::text::jsonb, updated_at = $3
     ${status === "draft" ? ", status = 'draft'" : ""} where id = $1`, [id, json(withIds(content, version)), ctx.now()]);
  return { ...l, content };
});

export const undoContent = (ctx: Ctx, id: number) => locked(ctx, id, async (db, l) => {
  if (!l.previous_content) throw new UserError("Aucune version précédente.");
  await db.q("update lessons set content = previous_content, previous_content = content, status = 'draft', updated_at = $2 where id = $1", [id, ctx.now()]);
});
