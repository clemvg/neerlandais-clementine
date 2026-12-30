import type { Ctx } from "@/lib/context";
import { enqueue } from "./jobs";
import { clip } from "@/lib/text";

export type IdeaCategory = "idee" | "theme" | "mot" | "situation";

export async function addIdea(ctx: Ctx, author: "admin" | "student", body: string, category: IdeaCategory = "idee", mediaId: number | null = null): Promise<number> {
  const [r] = await ctx.db.q<{ id: number }>(
    "insert into ideas (author, category, body, media_id, created_at) values ($1, $2, $3, $4, $5) returning id",
    [author, category, clip(body.trim(), 1000), mediaId, ctx.now()]);
  return r!.id;
}

const EXT: Record<string, string> = { "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp", "video/mp4": "mp4", "video/quicktime": "mov", "video/webm": "webm" };
export const allowedMime = (m: string) => Object.hasOwn(EXT, m);

export async function addMedia(ctx: Ctx, bytes: Uint8Array, mime: string): Promise<number> {
  const path = `${crypto.randomUUID()}.${EXT[mime]}`;
  await ctx.storage.put(path, bytes, mime);
  const [m] = await ctx.db.q<{ id: number }>("insert into media (path, mime, size, created_at) values ($1, $2, $3, $4) returning id", [path, mime, bytes.length, ctx.now()]);
  if (mime.startsWith("image/")) await enqueue(ctx.db, ctx.now(), "photo", { mediaId: m!.id });
  return m!.id;
}

/** Supprime une idée ; son média aussi, sauf si une leçon ou une séance l'utilise. */
export async function removeIdea(ctx: Ctx, id: number, author?: "student") {
  const [i] = await ctx.db.q<{ media_id: number | null }>(
    `delete from ideas where id = $1 and ($2::text is null or author = $2::text) returning media_id`, [id, author ?? null]);
  if (!i?.media_id) return;
  const ref = `%"media:${i.media_id}"%`;
  const used = await ctx.db.q("select 1 from lessons where content::text like $1 or previous_content::text like $1 union all select 1 from sessions where items::text like $1 union all select 1 from errors where exercise::text like $1 limit 1", [ref]);
  if (used.length) return;
  const [m] = await ctx.db.q<{ path: string }>("delete from media where id = $1 returning path", [i.media_id]);
  if (m) await ctx.storage.remove(m.path).catch(() => {});
}

export async function addWord(ctx: Ctx, input: string): Promise<{ nl: string; fr: string } | null> {
  const [nl = "", ...rest] = input.split("=");
  const w = { nl: clip(nl.trim(), 80), fr: clip(rest.join("=").trim(), 120) };
  if (!w.nl) return null;
  await ctx.db.q(
    `insert into words (nl, fr, created_at) values ($1, $2, $3)
     on conflict (lower(nl)) do update set fr = case when excluded.fr <> '' then excluded.fr else words.fr end, used_at = null`, [w.nl, w.fr, ctx.now()]);
  return w;
}
export async function addRemark(ctx: Ctx, body: string) {
  await ctx.db.q("insert into remarks (body, created_at) values ($1, $2)", [clip(body.trim(), 500), ctx.now()]);
}
