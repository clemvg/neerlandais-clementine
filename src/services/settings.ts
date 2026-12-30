import { z } from "zod";
import type { Ctx } from "@/lib/context";
import { json } from "@/adapters/db";

const hour = (min: string, max: string) => z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/).refine((t) => t >= min && t <= max, `entre ${min} et ${max}`);

export const settingsSchema = z.object({
  level: z.enum(["A1", "A2", "B1", "B2"]).default("A2"),
  sendTime: hour("05:00", "17:00").default("08:00"),      // message du jour
  reminderTime: hour("18:00", "22:30").default("20:00"),  // rappel unique
  reviewTime: hour("17:00", "22:30").default("19:00"),    // leçon du lendemain à l'admin
  themesTime: hour("07:00", "20:00").default("10:00"),    // dimanche, 3 thèmes
});
export type Settings = z.infer<typeof settingsSchema>;

export async function getSettings(ctx: Pick<Ctx, "db">): Promise<Settings> {
  const [r] = await ctx.db.q<{ data: unknown }>("select data from settings where id = 1");
  return settingsSchema.parse(r?.data ?? {});
}
export async function saveSettings(ctx: Pick<Ctx, "db">, patch: Partial<Settings>): Promise<Settings> {
  const next = settingsSchema.parse({ ...(await getSettings(ctx)), ...patch });
  await ctx.db.q("insert into settings (id, data) values (1, $1::text::jsonb) on conflict (id) do update set data = excluded.data", [json(next)]);
  return next;
}
