import { NextResponse } from "next/server";
import { z } from "zod";
import { clock, getCtx } from "@/lib/context";
import { signInitData } from "@/lib/auth";
import { SimTelegram } from "@/adapters/telegram";
import { addDays, brussels, fromBrussels } from "@/lib/time";
import { handleUpdate } from "@/services/bot";
import { runJobs } from "@/services/jobs";
import { tick } from "@/services/scheduler";

const op = z.discriminatedUnion("op", [
  z.object({ op: z.literal("state") }),
  z.object({ op: z.literal("text"), who: z.enum(["admin", "student"]), text: z.string().min(1).max(4000) }),
  z.object({ op: z.literal("press"), who: z.enum(["admin", "student"]), data: z.string().max(64) }),
  z.object({ op: z.literal("file"), who: z.enum(["admin", "student"]), mime: z.string(), base64: z.string().max(28_000_000), caption: z.string().max(1000) }),
  z.object({ op: z.literal("goto"), days: z.number().int().min(0).max(30), time: z.string().regex(/^\d\d:\d\d$/) }),
]);
let update = Date.now();

/** Simulateur Telegram. N'existe pas dès qu'un vrai jeton est configuré ou sur Vercel. */
export async function POST(req: Request) {
  const ctx = await getCtx().catch(() => null);
  if (!ctx?.config.simulated || !(ctx.telegram instanceof SimTelegram)) return new Response(null, { status: 404 });
  const parsed = op.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return new Response(null, { status: 400 });
  const o = parsed.data, tg = ctx.telegram;
  if ("who" in o) {
    const id = o.who === "admin" ? ctx.config.adminId : ctx.config.studentId;
    const chat = { id, type: "private" }, from = { id }, base = { message_id: 1, from, chat };
    if (o.op === "text") {
      tg.record(id, "user", o.text);
      await handleUpdate(ctx, { update_id: ++update, message: { ...base, text: o.text } });
    } else if (o.op === "press") {
      await handleUpdate(ctx, { update_id: ++update, callback_query: { id: "sim", from, data: o.data, message: { chat } } });
    } else {
      const bytes = new Uint8Array(Buffer.from(o.base64, "base64")), file_id = crypto.randomUUID();
      tg.files.set(file_id, bytes);
      tg.record(id, "user", `📎 ${o.caption || "(sans légende)"}`);
      await handleUpdate(ctx, { update_id: ++update, message: { ...base, caption: o.caption || undefined, document: { file_id, file_size: bytes.length, mime_type: o.mime } } });
      tg.files.delete(file_id);
    }
    await runJobs(ctx);
  }
  if (o.op === "goto") {
    const target = fromBrussels(addDays(brussels(ctx.now()).date, o.days), o.time);
    clock().offsetMs = target.getTime() - Date.now();
    await tick(ctx);
    await runJobs(ctx);
  }
  return NextResponse.json({
    now: brussels(ctx.now()), messages: tg.messages, toasts: tg.toasts.splice(0), adminId: ctx.config.adminId, studentId: ctx.config.studentId, appUrl: ctx.config.appUrl,
    auth: { admin: signInitData(ctx.config.adminId, ctx.config.botToken, ctx.now()), student: signInitData(ctx.config.studentId, ctx.config.botToken, ctx.now()) },
  });
}
