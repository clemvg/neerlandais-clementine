import { after, NextResponse } from "next/server";
import { getCtx } from "@/lib/context";
import { roleOf, verifyInitData } from "@/lib/auth";
import { actions, STARTS_JOB, type ActionName } from "@/lib/rpc";
import { zodMessage } from "@/lib/lesson";
import { UserError } from "@/services/sessions";
import { runJobs } from "@/services/jobs";

export const maxDuration = 300;
const fail = (status: number, error: string) => NextResponse.json({ error }, { status });

/** Point d'entrée unique : identité, puis rôle, puis format, puis action. */
export async function POST(req: Request, { params }: { params: Promise<{ action: string }> }) {
  try {
    const ctx = await getCtx();
    const [scheme, initData = ""] = (req.headers.get("authorization") ?? "").split(/ (.*)/s);
    const user = scheme === "tma" ? verifyInitData(initData, ctx.config.botToken, ctx.now()) : null;
    if (!user) return fail(401, "Ouvre l'application depuis Telegram.");
    const role = roleOf(ctx.config, user);
    if (!role) return fail(403, "Cette application est privée.");

    const { action: name } = await params;
    if (!Object.hasOwn(actions, name)) return fail(404, "Action inconnue.");
    const action = actions[name as ActionName];
    if (!action.roles.includes(role)) return fail(403, "Accès refusé.");

    const body = await req.text();
    if (body.length > 200_000) return fail(413, "Requête trop lourde.");
    let json: unknown;
    try { json = JSON.parse(body || "{}"); } catch { return fail(400, "Requête illisible."); }
    const input = action.input.safeParse(json);
    if (!input.success) return fail(400, zodMessage(input.error));

    const data = await action.run(ctx, input.data as never, role);
    if (STARTS_JOB.has(name as ActionName)) after(() => runJobs(ctx));
    return NextResponse.json({ data }, { headers: { "Cache-Control": "no-store" } });
  } catch (e) {
    if (e instanceof UserError) return fail(409, e.message);
    console.error("[rpc]", e instanceof Error ? e.message : e);
    return fail(500, "Quelque chose a coincé. Réessaie dans un instant.");
  }
}
