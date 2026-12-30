import { describe, expect, it } from "vitest";
import { addDays, brussels, fromBrussels, mondayOf, nextMonday } from "@/lib/time";
import { grade } from "@/lib/grading";
import { exerciseSchema, type Exercise } from "@/lib/lesson";
import { checkMediaSig, mediaUrl, signInitData, verifyInitData } from "@/lib/auth";
import { loadConfig } from "@/lib/config";

const base = { id: "x", prompt: "p", explanation: "e", focus: "f" };

describe("heure belge", () => {
  it("suit l'heure d'hiver et d'été", () => {
    expect(brussels(new Date("2027-01-15T07:00:00Z")).time).toBe("08:00");
    expect(brussels(new Date("2027-07-15T06:00:00Z")).time).toBe("08:00");
  });
  it("gère les nuits de changement d'heure (28 mars et 31 octobre 2027)", () => {
    expect(fromBrussels("2027-03-27", "08:00").toISOString()).toBe("2027-03-27T07:00:00.000Z");
    expect(fromBrussels("2027-03-28", "08:00").toISOString()).toBe("2027-03-28T06:00:00.000Z");
    expect(fromBrussels("2027-10-31", "08:00").toISOString()).toBe("2027-10-31T07:00:00.000Z");
  });
  it("change de date à minuit heure belge", () => {
    expect(brussels(new Date("2027-07-14T22:30:00Z"))).toEqual({ date: "2027-07-15", time: "00:30" });
  });
  it("calcule les semaines", () => {
    expect(mondayOf("2027-01-10")).toBe("2027-01-04");
    expect(nextMonday("2027-01-10")).toBe("2027-01-11");
    expect(addDays("2027-12-31", 1)).toBe("2028-01-01");
  });
});

describe("correction", () => {
  const cloze: Exercise = { ...base, type: "cloze", text: "a ___", hint: "", answers: ["Eén", "'s morgens"] };
  it("tolère casse, espaces, ponctuation et apostrophes", () => {
    expect(grade(cloze, { type: "cloze", text: "  ’S  Morgens. " }).correct).toBe(true);
  });
  it("accepte un accent oublié en le signalant", () => {
    const g = grade(cloze, { type: "cloze", text: "een" });
    expect(g.correct).toBe(true);
    expect(g.note).toContain("Eén");
  });
  it("refuse le vide, le faux et un mauvais type", () => {
    expect(grade(cloze, { type: "cloze", text: "" }).correct).toBe(false);
    expect(grade(cloze, { type: "cloze", text: "twee" }).correct).toBe(false);
    expect(grade(cloze, { type: "mcq", choice: 0 }).correct).toBe(false);
  });
  it("accepte plusieurs bonnes options et plusieurs ordres", () => {
    const m: Exercise = { ...base, type: "mcq", question: "", options: ["a", "b", "c"], correct: [0, 2] };
    expect([0, 1, 2].map((choice) => grade(m, { type: "mcq", choice }).correct)).toEqual([true, false, true]);
    const o: Exercise = { ...base, type: "order", tokens: ["nu", "eet", "ik"], answers: ["Ik eet nu.", "Nu eet ik."] };
    expect(grade(o, { type: "order", tokens: ["nu", "eet", "ik"] }).correct).toBe(true);
    expect(grade(o, { type: "order", tokens: ["eet", "nu", "ik"] }).correct).toBe(false);
  });
});

describe("validation des exercices", () => {
  const bad = (e: object) => expect(exerciseSchema.safeParse({ ...base, ...e }).success).toBe(false);
  it("refuse les exercices impossibles", () => {
    bad({ type: "mcq", options: ["a", "b", "c"], correct: [3] });
    bad({ type: "mcq", options: ["a", "A.", "c"], correct: [0] });
    bad({ type: "mcq", options: ["a", "b", "c"], correct: [0, 1, 2] });
    bad({ type: "cloze", text: "pas de trou", answers: ["x"] });
    bad({ type: "order", tokens: ["ik", "eet", "nu"], answers: ["Ik eet nu brood."] });
    bad({ type: "match", pairs: [{ image: "licorne", word: "a" }, { image: "ei", word: "b" }, { image: "mes", word: "c" }] });
  });
});

describe("identité Telegram", () => {
  const now = new Date("2027-01-04T08:00:00Z");
  const good = signInitData(2002, "123:abc", now);
  it("accepte une signature valide", () => expect(verifyInitData(good, "123:abc", now)).toBe(2002));
  it("refuse faux jeton, contenu modifié, expiration et doublons", () => {
    expect(verifyInitData(good, "123:autre", now)).toBeNull();
    expect(verifyInitData(good.replace("2002", "1001"), "123:abc", now)).toBeNull();
    expect(verifyInitData(good, "123:abc", new Date(now.getTime() + 25 * 3600_000))).toBeNull();
    expect(verifyInitData(`${good}&user=%7B%22id%22%3A1001%7D`, "123:abc", now)).toBeNull();
    expect(verifyInitData("", "123:abc", now)).toBeNull();
  });
  it("signe les liens de médias", () => {
    const cfg = { botToken: "123:abc" } as any;
    const u = new URL(mediaUrl(cfg, 7, now), "https://x");
    const exp = Number(u.searchParams.get("exp")), sig = u.searchParams.get("sig")!;
    expect(checkMediaSig(cfg, 7, exp, sig, now)).toBe(true);
    expect(checkMediaSig(cfg, 8, exp, sig, now)).toBe(false);
    expect(checkMediaSig(cfg, 7, exp + 1, sig, now)).toBe(false);
    expect(checkMediaSig(cfg, 7, exp, sig, new Date((exp + 1) * 1000))).toBe(false);
  });
});

describe("configuration", () => {
  it("n'autorise jamais la simulation une fois hébergé", () => {
    process.env.VERCEL = "1";
    try { expect(() => loadConfig()).toThrow(/TELEGRAM_BOT_TOKEN/); } finally { delete process.env.VERCEL; }
    expect(loadConfig().simulated).toBe(true);
  });
  it("exige toutes les clés dès qu'un vrai bot est branché", () => {
    process.env.TELEGRAM_BOT_TOKEN = "1:a";
    try { expect(() => loadConfig()).toThrow(/manquante/); } finally { delete process.env.TELEGRAM_BOT_TOKEN; }
  });
});
