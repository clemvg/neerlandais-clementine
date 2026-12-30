import { beforeEach, describe, expect, it } from "vitest";
import { testCtx, right, wrong, type TestCtx } from "./helpers";
import { ensureSession, getStreak, reportExercise, submitAnswer, UserError } from "@/services/sessions";
import { seedCooking } from "@/services/seed";
import { addDays } from "@/lib/time";

let ctx: TestCtx;
beforeEach(async () => { ctx = await testCtx(); });

/** Fait la leçon du jour ; `bad` = positions (dans les exercices nouveaux) à rater. */
async function play(date: string, bad: number[] = [], badWarm = false) {
  ctx.at(date, "09:00");
  const s = (await ensureSession(ctx, date))!;
  let fresh = 0, done = false;
  for (const [i, it] of s.items.entries()) {
    const miss = it.errorId === null ? bad.includes(fresh++) : badWarm;
    done = (await submitAnswer(ctx, date, i, miss ? wrong(it.exercise) : right(it.exercise))).done;
  }
  expect(done).toBe(true);
  return s;
}
const warm = (s: { items: { errorId: number | null; exercise: { id: string } }[] }) => s.items.filter((i) => i.errorId !== null).map((i) => i.exercise.id);

describe("séance et erreurs", () => {
  it("reprend les erreurs à J+1, J+3 et J+7 puis les considère acquises", async () => {
    await seedCooking(ctx, "2027-01-04", "approved");
    await play("2027-01-04", [1, 4]);
    const plan: Record<string, string[]> = {};
    for (let d = 1; d <= 8; d++) { const date = addDays("2027-01-04", d); plan[d] = warm(await play(date)); }
    const two = ["cuisine1-2", "cuisine1-5"];
    expect(plan).toEqual({ 1: two, 2: [], 3: two, 4: [], 5: [], 6: [], 7: two, 8: [] });
    expect(await ctx.db.q("select status from errors")).toEqual([{ status: "resolved" }, { status: "resolved" }]);
  });

  it("une rechute repart de J+1", async () => {
    await seedCooking(ctx, "2027-01-04", "approved");
    await play("2027-01-04", [0]);
    await play("2027-01-05", [], true);
    expect(warm(await play("2027-01-06"))).toEqual(["cuisine1-1"]);
    expect((await ctx.db.q("select wrong_count from errors"))[0]).toEqual({ wrong_count: 2 });
  });

  it("limite les reprises : 3 de la veille au plus, 15 exercices au total", async () => {
    await seedCooking(ctx, "2027-01-04", "approved");
    await play("2027-01-04", [0, 1, 2, 3, 4, 5, 6]);
    const s = await play("2027-01-05");
    expect(warm(s)).toHaveLength(3);
    expect(s.items.slice(0, 3).every((i) => i.errorId !== null)).toBe(true);
    const s3 = await play("2027-01-07");
    expect(s3.items.length).toBeLessThanOrEqual(15);
  });

  it("n'enregistre une réponse qu'une fois et fige la séance", async () => {
    await seedCooking(ctx, "2027-01-04", "approved");
    ctx.at("2027-01-04", "09:00");
    const s = (await ensureSession(ctx, "2027-01-04"))!;
    const ex = s.items[0]!.exercise;
    await submitAnswer(ctx, s.date, 0, wrong(ex));
    await submitAnswer(ctx, s.date, 0, right(ex));
    expect(await ctx.db.q("select correct from attempts")).toEqual([{ correct: false }]);
    await expect(submitAnswer(ctx, s.date, 99, right(ex))).rejects.toThrow(UserError);
    ctx.at("2027-01-06", "09:00");
    await expect(submitAnswer(ctx, s.date, 1, right(ex))).rejects.toThrow(/plus ouverte/);
  });

  it("sans validation, une révision part, et pas avant l'heure", async () => {
    await seedCooking(ctx, "2027-01-04", "draft");
    ctx.at("2027-01-04", "07:30");
    expect(await ensureSession(ctx, "2027-01-04")).toBeNull();
    ctx.at("2027-01-04", "08:00");
    const s = (await ensureSession(ctx, "2027-01-04"))!;
    expect(s.kind).toBe("review");
    expect(s.items).toHaveLength(10);
    const [l] = await ctx.db.q("select status from lessons where kind = 'theme' and date = '2027-01-04'");
    expect(l!.status).toBe("missed");
  });

  it("la révision reprend la matière déjà vue, sans doublon", async () => {
    await seedCooking(ctx, "2027-01-04", "approved");
    for (let d = 0; d < 7; d++) await play(addDays("2027-01-04", d), [d]);
    const s = await play("2027-01-11");
    const ids = s.items.map((i) => i.exercise.id);
    expect(s.kind).toBe("review");
    expect(new Set(ids).size).toBe(ids.length);
    expect(ids.every((i) => i.startsWith("cuisine"))).toBe(true);
  });

  it("un exercice signalé ne revient plus", async () => {
    await seedCooking(ctx, "2027-01-04", "approved");
    await play("2027-01-04", [2]);
    await reportExercise(ctx, "2027-01-04", 2, "bizarre");
    expect(warm(await play("2027-01-05"))).toEqual([]);
  });

  it("deux ouvertures simultanées créent une seule séance", async () => {
    await seedCooking(ctx, "2027-01-04", "approved");
    const [a, b] = await Promise.all([ensureSession(ctx, "2027-01-04"), ensureSession(ctx, "2027-01-04")]);
    expect(a).toEqual(b);
  });
});

describe("flamme", () => {
  it("compte les jours de suite, tolère aujourd'hui en cours et repart après un jour manqué", async () => {
    await seedCooking(ctx, "2027-01-04", "approved");
    await play("2027-01-04"); await play("2027-01-05");
    expect(await getStreak(ctx.db, "2027-01-05")).toEqual({ streak: 2, doneToday: true });
    ctx.at("2027-01-06", "09:00"); await ensureSession(ctx, "2027-01-06");
    expect(await getStreak(ctx.db, "2027-01-06")).toEqual({ streak: 2, doneToday: false });
    await play("2027-01-07");
    expect((await getStreak(ctx.db, "2027-01-07")).streak).toBe(1);
  });
  it("finir après minuit compte pour la veille", async () => {
    await seedCooking(ctx, "2027-01-04", "approved");
    ctx.at("2027-01-04", "23:58");
    const s = (await ensureSession(ctx, "2027-01-04"))!;
    ctx.at("2027-01-05", "00:05");
    for (const [i, it] of s.items.entries()) await submitAnswer(ctx, s.date, i, right(it.exercise));
    expect((await getStreak(ctx.db, "2027-01-05")).streak).toBe(1);
  });
});
