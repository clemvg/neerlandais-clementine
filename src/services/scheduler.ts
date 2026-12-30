import type { Ctx } from "@/lib/context";
import { addDays, brussels, nextMonday, weekday } from "@/lib/time";
import { enqueue, freeDates } from "./jobs";
import { lessonOn } from "./lessons";
import { ensureSession, getStreak } from "./sessions";
import { getSettings } from "./settings";
import * as msg from "./messages";

/**
 * Exécute une action une seule fois par clé. Si elle échoue, la clé est rendue
 * et le tic suivant (5 minutes plus tard) réessaie.
 */
async function once(ctx: Ctx, key: string, fn: () => Promise<void>): Promise<boolean> {
  const r = await ctx.db.q("insert into once (key, created_at) values ($1, $2) on conflict do nothing returning key", [key, ctx.now()]);
  if (!r.length) return false;
  try { await fn(); return true; }
  catch (e) { await ctx.db.q("delete from once where key = $1", [key]); throw e; }
}

/** Appelé toutes les 5 minutes. Tout est calculé en heure belge, été comme hiver. */
export async function tick(ctx: Ctx): Promise<{ done: string[]; errors: string[] }> {
  const { date, time } = brussels(ctx.now());
  const s = await getSettings(ctx);
  const { adminId, studentId, studentName, appUrl } = ctx.config;
  const done: string[] = [];
  const errors: string[] = [];
  const step = async (name: string, when: boolean, fn: () => Promise<void>) => {
    if (!when) return;
    try { if (await once(ctx, `${name}:${date}`, fn)) done.push(name); }
    catch (e) { const m = `${name} : ${e instanceof Error ? e.message : e}`; console.error("[tic]", m); errors.push(m); }
  };

  // Après 23 h, on n'envoie plus rien : trop tard pour un message en retard.
  const awake = time < "23:00";

  await step("message", awake && time >= s.sendTime, async () => {
    const session = await ensureSession(ctx, date, { force: true });
    if (!session || session.completed_at) return;
    const { streak } = await getStreak(ctx.db, date);
    const m = msg.daily(appUrl, studentName, streak, session.content.title, session.items.length, session.kind === "review");
    await ctx.telegram.send(studentId, m.text, m.keyboard);
  });

  // Rappel unique, jamais collé à un message du jour parti en retard.
  const [sent] = await ctx.db.q<{ created_at: Date }>("select created_at from once where key = $1", [`message:${date}`]);
  const longAgo = sent && ctx.now().getTime() - new Date(sent.created_at).getTime() >= 60 * 60_000;
  await step("rappel", Boolean(awake && time >= s.reminderTime && longAgo), async () => {
    const session = await ensureSession(ctx, date, { force: true });
    if (!session || session.completed_at) return;
    const { streak } = await getStreak(ctx.db, date);
    const started = (await ctx.db.q("select 1 from attempts where session_date = $1::text::date limit 1", [date])).length > 0;
    const m = msg.reminder(appUrl, studentName, streak, started);
    await ctx.telegram.send(studentId, m.text, m.keyboard);
  });

  await step("themes", weekday(date) === 7 && time >= s.themesTime, async () => {
    const start = nextMonday(date);
    const [w] = await ctx.db.q<{ status: string }>("select status from weeks where start_date = $1::text::date", [start]);
    if (w?.status === "generating" || !(await freeDates(ctx, start)).length) return;
    await enqueue(ctx.db, ctx.now(), "themes", { weekStart: start }, `themes:${start}`);
  });

  await step("veille", awake && time >= s.reviewTime, async () => {
    const tomorrow = addDays(date, 1);
    const l = await lessonOn(ctx.db, tomorrow);
    if (l) {
      const m = msg.lessonPreview(appUrl, l, l.status === "approved" ? "🌙 La leçon de demain est prête" : "🌙 La leçon de demain attend ta validation");
      await ctx.telegram.send(adminId, m.text, m.keyboard);
    } else {
      await ctx.telegram.send(adminId, "🌙 Pas de leçon prévue demain : une révision partira. Pour préparer la suite : /themes");
    }
  });
  return { done, errors };
}
