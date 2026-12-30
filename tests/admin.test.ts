import { beforeEach, describe, expect, it } from "vitest";
import { ADMIN, STUDENT, click, count, last, press, raw, testCtx, text, type TestCtx } from "./helpers";
import { tick } from "@/services/scheduler";
import { runJobs } from "@/services/jobs";
import { ensureSession, reportExercise, submitAnswer } from "@/services/sessions";
import { seedCooking } from "@/services/seed";
import { LlmError } from "@/adapters/llm";
import { approveAll, lessonOn, lessonsBetween, versionOf } from "@/services/lessons";
import { saveSettings } from "@/services/settings";
import { right } from "./helpers";
import { fromBrussels } from "@/lib/time";

let ctx: TestCtx;
beforeEach(async () => { ctx = await testCtx(); });
const SUN = "2027-01-10", MON = "2027-01-11";

async function weekReady() {
  ctx.at(SUN, "10:00");
  await tick(ctx); await runJobs(ctx);
  await click(ctx, ADMIN, "1.");
  await runJobs(ctx);
}

describe("semaine complète", () => {
  it("dimanche → thème → 7 leçons → validation → message → rappel", async () => {
    await text(ctx, ADMIN, "Aller au marché de Louvain");
    await text(ctx, STUDENT, "Parler avec ma belle-mère");
    ctx.at(SUN, "09:55"); await tick(ctx); await runJobs(ctx);
    expect(last(ctx, ADMIN)).not.toContain("Thème");
    await weekReady();
    expect(last(ctx, ADMIN)).toContain("7 leçons à valider");
    const week = await lessonsBetween(ctx.db, MON, "2027-01-17");
    expect(new Set(week.map((l) => l.content.title)).size).toBe(7);
    expect((await ctx.db.q("select 1 from ideas where used_at is not null")).length).toBe(1);

    ctx.at(SUN, "19:00"); await tick(ctx);
    expect(last(ctx, ADMIN)).toContain("attend ta validation");
    await click(ctx, ADMIN, "Tout valider");
    expect(last(ctx, ADMIN)).toContain("7 leçons validées");

    ctx.at(MON, "07:55"); expect((await tick(ctx)).done).toEqual([]);
    ctx.at(MON, "08:00"); expect((await tick(ctx)).done).toEqual(["message"]);
    expect(last(ctx, STUDENT)).toContain("Goeiemorgen");
    ctx.at(MON, "08:05"); expect((await tick(ctx)).done).toEqual([]);
    ctx.at(MON, "20:00"); expect((await tick(ctx)).done).toContain("rappel");
    const n = count(ctx, STUDENT);
    ctx.at(MON, "20:05"); await tick(ctx);
    ctx.at(MON, "22:55"); await tick(ctx);
    expect(count(ctx, STUDENT)).toBe(n);
  });

  it("pas de rappel si la leçon est finie", async () => {
    await seedCooking(ctx, "2027-01-04", "approved");
    ctx.at("2027-01-04", "08:00"); await tick(ctx);
    const s = (await ensureSession(ctx, "2027-01-04"))!;
    for (const [i, it] of s.items.entries()) await submitAnswer(ctx, s.date, i, right(it.exercise));
    const n = count(ctx, STUDENT);
    ctx.at("2027-01-04", "20:00"); await tick(ctx);
    expect(count(ctx, STUDENT)).toBe(n);
  });

  it("le message part à 8 h belges avant et après le passage à l'été", async () => {
    for (const [d, utc] of [["2027-03-27", "07"], ["2027-03-28", "06"]] as const) {
      ctx.at(d, "07:55"); expect((await tick(ctx)).done).not.toContain("message");
      ctx.at(d, "08:00"); expect(ctx.now().toISOString()).toContain(`T${utc}:00`);
      expect((await tick(ctx)).done).toContain("message");
    }
    expect(fromBrussels("2027-03-28", "08:00").getUTCHours()).toBe(6);
  });

  it("respecte l'heure choisie", async () => {
    await saveSettings(ctx, { sendTime: "12:30" });
    ctx.at("2027-01-04", "12:25"); expect((await tick(ctx)).done).toEqual([]);
    ctx.at("2027-01-04", "12:30"); expect((await tick(ctx)).done).toEqual(["message"]);
  });
  it("une panne de Telegram est rattrapée au tic suivant", async () => {
    ctx.at("2027-01-04", "08:00"); ctx.telegram.failNext = 1;
    expect((await tick(ctx)).errors).toHaveLength(1);
    ctx.plus(5); expect((await tick(ctx)).done).toEqual(["message"]);
    expect(count(ctx, STUDENT)).toBe(1);
  });
  it("après une longue panne, message et rappel ne partent pas ensemble", async () => {
    ctx.at("2027-01-04", "20:30"); await tick(ctx); ctx.plus(5); await tick(ctx);
    expect(count(ctx, STUDENT)).toBe(1);
    ctx.at("2027-01-04", "23:30"); await tick(ctx);
    expect(count(ctx, STUDENT)).toBe(1);
  });
});

describe("corrections par l'admin", () => {
  it("feedback → correction → nouvelle validation → annulation", async () => {
    await seedCooking(ctx, "2027-01-04", "approved");
    const l = (await lessonOn(ctx.db, "2027-01-06"))!;
    await press(ctx, ADMIN, `edit:${l.id}`);
    await text(ctx, ADMIN, "Plus de phrases au passé");
    expect(last(ctx, ADMIN)).toContain("Je corrige");
    await runJobs(ctx);
    expect(last(ctx, ADMIN)).toContain("Leçon corrigée");
    expect(last(ctx, ADMIN)).toContain("à valider");
    let n = (await lessonOn(ctx.db, "2027-01-06"))!;
    expect([n.status, n.content.intro.includes("Plus de phrases au passé")]).toEqual(["draft", true]);
    expect(n.content.exercises[0]!.id).not.toBe(l.content.exercises[0]!.id);
    await click(ctx, ADMIN, "Retenir");
    expect((await ctx.db.q("select body from remarks"))[0]!.body).toBe("Plus de phrases au passé");
    await click(ctx, ADMIN, "Version précédente");
    n = (await lessonOn(ctx.db, "2027-01-06"))!;
    expect(n.content.intro).toBe(l.content.intro);
    await press(ctx, ADMIN, `ok:${l.id}:${versionOf(n)}`);
    expect((await lessonOn(ctx.db, "2027-01-06"))!.status).toBe("approved");
  });
  it("Telegram en panne pendant une correction : l'IA ne corrige qu'une fois", async () => {
    await seedCooking(ctx, "2027-01-04", "draft");
    const l = (await lessonOn(ctx.db, "2027-01-06"))!;
    await press(ctx, ADMIN, `edit:${l.id}`); await text(ctx, ADMIN, "Plus court");
    ctx.telegram.failNext = 1;
    await runJobs(ctx); ctx.plus(5); await runJobs(ctx);
    expect(ctx.llm.calls.filter((c) => c.task === "revise")).toHaveLength(1);
    expect(last(ctx, ADMIN)).toContain("Leçon corrigée");
  });
  it("une leçon partie ne se modifie plus", async () => {
    await seedCooking(ctx, "2027-01-04", "approved");
    const l = (await lessonOn(ctx.db, "2027-01-04"))!;
    await ensureSession(ctx, "2027-01-04");
    await press(ctx, ADMIN, `ok:${l.id}`);
    expect(last(ctx, ADMIN)).toContain("Trop tard");
  });
});

describe("pannes de l'IA", () => {
  it("limite atteinte : on attend puis on reprend, sans perdre de leçon", async () => {
    ctx.at(SUN, "10:00"); await tick(ctx); await runJobs(ctx);
    await click(ctx, ADMIN, "1.");
    ctx.llm.queue = [JSON.stringify({ angles: Array.from({ length: 7 }, (_, i) => ({ title: `Angle ${i}` })) }), new LlmError("rate_limit", "429", 600_000)];
    await runJobs(ctx);
    expect(await lessonsBetween(ctx.db, MON, "2027-01-17")).toHaveLength(0);
    ctx.plus(1); await runJobs(ctx); // les autres jours avancent
    ctx.plus(15); await runJobs(ctx);
    expect(await lessonsBetween(ctx.db, MON, "2027-01-17")).toHaveLength(7);
    expect(last(ctx, ADMIN)).toContain("La semaine est prête");
  });
  it("réponse invalide : l'IA reçoit ses erreurs et corrige", async () => {
    ctx.at(SUN, "10:00"); await tick(ctx);
    ctx.llm.queue = ["pas du json", '{"themes":[]}'];
    await runJobs(ctx);
    expect(ctx.llm.calls).toHaveLength(3);
    expect(ctx.llm.calls[2]!.user).toContain("réponse précédente était invalide");
    expect(last(ctx, ADMIN)).toContain("Thème de la semaine");
  });
  it("IA absente : des thèmes locaux partent quand même", async () => {
    await text(ctx, ADMIN, "Le carnaval d'Alost");
    ctx.at(SUN, "10:00"); await tick(ctx);
    ctx.llm.queue = [new LlmError("unavailable", "panne")];
    await runJobs(ctx);
    expect(last(ctx, ADMIN)).toContain("Le carnaval d'Alost");
  });
  it("échec définitif : l'admin est prévenu et peut relancer", async () => {
    ctx.at(SUN, "10:00"); await tick(ctx); await runJobs(ctx);
    await click(ctx, ADMIN, "1.");
    ctx.llm.queue = [new LlmError("config", "clé refusée")];
    await runJobs(ctx);
    expect(last(ctx, ADMIN)).toContain("clé refusée");
    await click(ctx, ADMIN, "Réessayer"); await runJobs(ctx);
    expect(await lessonsBetween(ctx.db, MON, "2027-01-17")).toHaveLength(7);
  });
  it("une photo inventée par l'IA est refusée", async () => {
    ctx.at(SUN, "10:00"); await tick(ctx); await runJobs(ctx);
    await click(ctx, ADMIN, "1.");
    await runJobs(ctx, 0);
    const { COOKING } = await import("@/services/seed");
    const bad = structuredClone(COOKING[0]!);
    (bad.exercises[0] as any).pairs[0].image = "media:999";
    ctx.llm.queue = [JSON.stringify({ angles: Array.from({ length: 7 }, (_, i) => ({ title: `Angle ${i}` })) }), JSON.stringify(bad)];
    await runJobs(ctx);
    expect(ctx.llm.calls.some((c) => c.user.includes("photo inconnue"))).toBe(true);
    expect(JSON.stringify((await lessonOn(ctx.db, MON))!.content)).not.toContain("media:999");
  });
});

describe("bot : accès et boîte à idées", () => {
  const photo = (over: object = {}) => ({ message: { message_id: 1, from: { id: ADMIN }, chat: { id: ADMIN, type: "private" }, photo: [{ file_id: "p", file_size: 1000 }], ...over } });
  it("ignore les inconnus et les groupes", async () => {
    await text(ctx, 666, "/start");
    await raw(ctx, { message: { message_id: 1, from: { id: ADMIN }, chat: { id: -5, type: "group" }, text: "/semaine" } });
    expect(ctx.telegram.messages).toHaveLength(0);
  });
  it("l'élève ne peut pas utiliser les boutons ni les commandes admin", async () => {
    await seedCooking(ctx, "2027-01-04", "draft");
    const l = (await lessonOn(ctx.db, "2027-01-05"))!;
    await press(ctx, STUDENT, `ok:${l.id}`);
    await text(ctx, STUDENT, "/remarque tout en facile");
    expect((await lessonOn(ctx.db, "2027-01-05"))!.status).toBe("draft");
    expect(await ctx.db.q("select 1 from remarks")).toHaveLength(0);
  });
  it("une mise à jour reçue deux fois ne compte qu'une fois", async () => {
    const u = { message: { message_id: 1, from: { id: ADMIN }, chat: { id: ADMIN, type: "private" }, text: "Une idée" } };
    await raw(ctx, u, 90001); await raw(ctx, u, 90001);
    expect(await ctx.db.q("select 1 from ideas")).toHaveLength(1);
  });
  it("photo avec légende, sans légende, trop lourde, mauvais format", async () => {
    ctx.telegram.files.set("p", new Uint8Array([1, 2, 3]));
    await raw(ctx, photo({ caption: "Les gaufres de mamie" }));
    await runJobs(ctx);
    expect((await ctx.db.q("select description from media"))[0]!.description).toContain("Simulation");
    expect(ctx.llm.calls.at(-1)!.images).toHaveLength(1);
    await raw(ctx, photo());
    expect(last(ctx, ADMIN)).toContain("légende");
    await text(ctx, ADMIN, "Le tram 4");
    expect((await ctx.db.q("select body from ideas order by id")).map((i) => i.body)).toEqual(["Les gaufres de mamie", "Le tram 4"]);
    await raw(ctx, photo({ photo: undefined, video: { file_id: "v", file_size: 21 * 1024 * 1024, mime_type: "video/mp4" } }));
    expect(last(ctx, ADMIN)).toContain("20 Mo");
    await raw(ctx, photo({ photo: undefined, document: { file_id: "v", file_size: 10, mime_type: "text/html" } }));
    expect(last(ctx, ADMIN)).toContain("pris en charge");
    await click(ctx, ADMIN, "Supprimer");
    expect(await ctx.db.q("select 1 from media")).toHaveLength(1);
  });
  it("mots, remarques, progrès, aide", async () => {
    await text(ctx, ADMIN, "/mot de fiets = le vélo");
    await text(ctx, ADMIN, "/remarque"); await text(ctx, ADMIN, "Plus d'humour");
    await text(ctx, ADMIN, "/progres"); expect(last(ctx, ADMIN)).toContain("pas encore de données");
    await text(ctx, ADMIN, "/aide"); expect(last(ctx, ADMIN)).toContain("/semaine");
    await weekReady();
    const prompt = ctx.llm.calls.find((c) => c.task === "lesson")!.user;
    expect(prompt).toContain("Plus d'humour");
    expect(prompt).toContain("de fiets");
  });
  it("échappe le HTML des textes reçus", async () => {
    await text(ctx, ADMIN, "/mot <b>x</b>");
    expect(last(ctx, ADMIN)).toContain("&lt;b&gt;x");
  });
});

describe("défauts trouvés à la relecture", () => {
  it("une correction demandée retire la validation, même si l'IA échoue", async () => {
    await seedCooking(ctx, "2027-01-04", "approved");
    const l = (await lessonOn(ctx.db, "2027-01-05"))!;
    await press(ctx, ADMIN, `edit:${l.id}`); await text(ctx, ADMIN, "La phrase 3 est fausse");
    ctx.llm.queue = [new LlmError("config", "clé refusée")];
    await runJobs(ctx);
    ctx.at("2027-01-05", "08:00"); await tick(ctx);
    expect((await ensureSession(ctx, "2027-01-05"))!.kind).toBe("review");
  });
  it("un vieux bouton « Valider » ne valide pas un contenu non relu", async () => {
    await seedCooking(ctx, "2027-01-04", "draft");
    const l = (await lessonOn(ctx.db, "2027-01-06"))!;
    const seen = ctx.now().getTime();
    ctx.plus(1); await press(ctx, ADMIN, `edit:${l.id}`); await text(ctx, ADMIN, "Plus court"); await runJobs(ctx);
    await press(ctx, ADMIN, `ok:${l.id}:${versionOf(l)}`);
    expect(last(ctx, ADMIN)).toContain("a changé");
    expect(await approveAll(ctx, "2027-01-04", "2027-01-10", seen)).toEqual({ approved: 6, skipped: 1 });
    expect((await lessonOn(ctx.db, "2027-01-06"))!.status).toBe("draft");
  });
  it("un vieux bouton de thème est refusé", async () => {
    await text(ctx, ADMIN, "Alpha"); ctx.at(SUN, "10:00"); await tick(ctx); await runJobs(ctx);
    const old = ctx.telegram.messages.at(-1)!.keyboard![0]![0]!.data!;
    await text(ctx, ADMIN, "Beta"); await click(ctx, ADMIN, "Trois autres"); await runJobs(ctx);
    await press(ctx, ADMIN, old);
    expect(last(ctx, ADMIN)).toContain("remplacés");
    expect((await ctx.db.q("select status from weeks"))[0]!.status).toBe("proposed");
  });
  it("un exercice signalé après une bonne réponse ne revient pas en révision", async () => {
    await seedCooking(ctx, "2027-01-04", "approved");
    ctx.at("2027-01-04", "09:00");
    const s = (await ensureSession(ctx, "2027-01-04"))!;
    for (const [i, it] of s.items.entries()) await submitAnswer(ctx, s.date, i, right(it.exercise));
    await reportExercise(ctx, s.date, 0, "");
    await ctx.db.q("update lessons set status = 'draft' where date = '2027-01-05'");
    ctx.at("2027-01-05", "09:00");
    expect((await ensureSession(ctx, "2027-01-05"))!.items.map((i) => i.exercise.id)).not.toContain(s.items[0]!.exercise.id);
  });
  it("/themes sur une semaine complète ne touche à rien", async () => {
    await seedCooking(ctx, "2027-01-11", "approved");
    await text(ctx, ADMIN, "/themes");
    expect(ctx.telegram.messages.some((m) => m.text.includes("déjà complète"))).toBe(true);
    expect(await ctx.db.q("select 1 from jobs")).toHaveLength(0);
  });
  it("un émoji coupé au mauvais endroit ne bloque pas les thèmes de secours", async () => {
    await text(ctx, ADMIN, "a".repeat(59) + "🍊 fin");
    ctx.at(SUN, "10:00"); await tick(ctx); ctx.llm.queue = [new LlmError("unavailable", "panne")]; await runJobs(ctx);
    expect(last(ctx, ADMIN)).toContain("Thème de la semaine");
  });
  it("la légende d'un album vaut pour toutes ses photos, quel que soit l'ordre", async () => {
    ctx.telegram.files.set("p", new Uint8Array([1]));
    const item = (caption?: string) => raw(ctx, { message: { message_id: 1, from: { id: ADMIN }, chat: { id: ADMIN, type: "private" }, photo: [{ file_id: "p" }], media_group_id: "g", caption } });
    await item(); await item("Vacances à Ostende"); await item();
    await text(ctx, ADMIN, "Autre idée");
    expect((await ctx.db.q("select body from ideas order by id")).map((i) => i.body)).toEqual(["Vacances à Ostende", "Vacances à Ostende", "Vacances à Ostende", "Autre idée"]);
  });
});
