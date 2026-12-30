import { getCtx } from "@/lib/context";
import { checkMediaSig } from "@/lib/auth";

export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const ctx = await getCtx();
  const q = new URL(req.url).searchParams;
  const id = Number((await params).id), exp = Number(q.get("exp"));
  if (!Number.isSafeInteger(id) || !checkMediaSig(ctx.config, id, exp, q.get("sig") ?? "", ctx.now())) return new Response(null, { status: 403 });
  const [m] = await ctx.db.q<{ path: string; mime: string }>("select path, mime from media where id = $1", [id]);
  if (!m) return new Response(null, { status: 404 });
  const direct = await ctx.storage.signedUrl(m.path, 6 * 3600);
  if (direct) return new Response(null, { status: 302, headers: { Location: direct, "Cache-Control": "private, max-age=3600" } });
  return new Response((await ctx.storage.get(m.path)) as BodyInit, { headers: { "Content-Type": m.mime, "Cache-Control": "private, max-age=3600" } });
}
