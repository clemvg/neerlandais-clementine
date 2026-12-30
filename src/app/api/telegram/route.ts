import { after } from "next/server";
import { getCtx } from "@/lib/context";
import { safeEqual, webhookSecret } from "@/lib/auth";
import { handleUpdate, type TgUpdate } from "@/services/bot";
import { runJobs } from "@/services/jobs";

export const maxDuration = 300;

export async function POST(req: Request) {
  const ctx = await getCtx();
  if (!safeEqual(req.headers.get("x-telegram-bot-api-secret-token") ?? "", webhookSecret(ctx.config))) return new Response(null, { status: 401 });
  const update = (await req.json().catch(() => null)) as TgUpdate | null;
  if (!Number.isSafeInteger(update?.update_id)) return new Response(null, { status: 400 });
  await handleUpdate(ctx, update!);
  after(() => runJobs(ctx));
  return new Response("ok");
}
