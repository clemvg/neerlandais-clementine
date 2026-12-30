import type { Db } from "@/adapters/db";
import { addDays } from "@/lib/time";
import { getStreak } from "./sessions";

export async function getProgress(db: Db, today: string) {
  const [t] = await db.q<{ done: number; started: number }>(
    "select count(*) filter (where completed_at is not null)::int as done, count(*)::int as started from sessions where date <= $1::text::date", [today]);
  const rate = async (days: number) => {
    const [r] = await db.q<{ ok: number; n: number }>(
      "select count(*) filter (where correct)::int as ok, count(*)::int as n from attempts where session_date > $1::text::date", [addDays(today, -days)]);
    return r!.n ? Math.round((100 * r!.ok) / r!.n) : null;
  };
  const frequent = await db.q<{ focus: string; wrong: number; total: number }>(
    `select focus, count(*) filter (where not correct)::int as wrong, count(*)::int as total from attempts
     group by focus having count(*) filter (where not correct) > 0 order by wrong desc, total limit 8`);
  const examples = await db.q<{ exercise: any; wrong_count: number; stage: number; status: string }>(
    "select exercise, wrong_count, stage, status from errors where status <> 'reported' order by (status = 'active') desc, wrong_count desc, id desc limit 8");
  const [e] = await db.q<{ active: number; resolved: number }>(
    "select count(*) filter (where status = 'active')::int as active, count(*) filter (where status = 'resolved')::int as resolved from errors");
  const days = await db.q<{ date: string; ok: number; n: number; done: boolean }>(
    `select s.date, count(a.id) filter (where a.correct)::int as ok, count(a.id)::int as n, s.completed_at is not null as done
     from sessions s left join attempts a on a.session_date = s.date where s.date > $1::text::date group by s.date order by s.date`, [addDays(today, -14)]);
  return { ...(await getStreak(db, today)), lessonsDone: t!.done, lessonsSent: t!.started, rate7: await rate(7), rate30: await rate(30), frequent, examples, errors: e!, days };
}
export type Progress = Awaited<ReturnType<typeof getProgress>>;
