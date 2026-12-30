import type { Ctx } from "@/lib/context";
import { json } from "@/adapters/db";
import { addDays, brussels, mondayOf } from "@/lib/time";
import { lessonSchema, withIds } from "@/lib/lesson";
import l1 from "@/content/cuisine/1.json";
import l2 from "@/content/cuisine/2.json";
import l3 from "@/content/cuisine/3.json";
import l4 from "@/content/cuisine/4.json";
import l5 from "@/content/cuisine/5.json";
import l6 from "@/content/cuisine/6.json";
import l7 from "@/content/cuisine/7.json";

export const COOKING = [l1, l2, l3, l4, l5, l6, l7].map((l) => lessonSchema.parse(l));

/** Installe les 7 leçons de cuisine à partir d'une date. N'écrase jamais une leçon existante. */
export async function seedCooking(ctx: Pick<Ctx, "db" | "now">, start: string, status: "draft" | "approved"): Promise<number> {
  const now = ctx.now();
  let added = 0;
  await ctx.db.tx(async (db) => {
    for (const [i, lesson] of COOKING.entries()) {
      const date = addDays(start, i);
      const [w] = await db.q<{ id: number }>(
        `insert into weeks (start_date, theme, status, created_at) values ($1::text::date, 'La cuisine', 'ready', $2)
         on conflict (start_date) do update set theme = coalesce(weeks.theme, excluded.theme) returning id`, [mondayOf(date), now]);
      const r = await db.q(
        `insert into lessons (week_id, date, status, content, created_at, updated_at)
         values ($1, $2::text::date, $3, $4::text::jsonb, $5, $5) on conflict (date, kind) do nothing returning id`,
        [w!.id, date, status, json(withIds(lesson, `cuisine${i + 1}`)), now]);
      added += r.length;
    }
  });
  return added;
}

/** Simulation : la leçon 1 est pour aujourd'hui. Les trois premières sont validées, le reste attend l'admin. */
export async function seedDemo(ctx: Ctx) {
  if ((await ctx.db.q("select 1 from lessons limit 1")).length) return;
  const today = brussels(ctx.now()).date;
  await seedCooking(ctx, today, "draft");
  await ctx.db.q("update lessons set status = 'approved' where date <= $1::text::date", [addDays(today, 2)]);
}
