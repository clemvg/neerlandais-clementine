import { after, NextResponse } from "next/server";
import { getCtx } from "@/lib/context";
import { safeEqual } from "@/lib/auth";
import { tick } from "@/services/scheduler";
import { runJobs } from "@/services/jobs";

export const maxDuration = 300;

export async function POST(req: Request) {
  const ctx = await getCtx();
  if (!safeEqual(req.headers.get("authorization") ?? "", `Bearer ${ctx.config.cronSecret}`)) return new Response(null, { status: 401 });
  const { done, errors } = await tick(ctx);
  after(() => runJobs(ctx));
  return NextResponse.json({ done, errors: errors.length });
}
