import type { Answer, Exercise } from "./lesson";

/** Tolérant sur la casse, la ponctuation, les espaces et les apostrophes typographiques. */
export function normalize(s: string): string {
  return s.normalize("NFC").toLowerCase()
    .replace(/[’‘`´]/g, "'")
    .replace(/[.,!?;:…"«»()]/g, " ")
    .replace(/\s+/g, " ").trim();
}
const stripAccents = (s: string) => s.normalize("NFD").replace(/\p{M}/gu, "");

export type Grade = { correct: boolean; expected: string[]; note?: string };

/** Fonction pure, partagée : le téléphone corrige tout de suite, le serveur re-corrige et enregistre. */
export function grade(ex: Exercise, answer: Answer): Grade {
  const expected = expectedAnswers(ex);
  if (ex.type !== answer.type) return { correct: false, expected };
  if (ex.type === "mcq" && answer.type === "mcq")
    return { correct: ex.correct.includes(answer.choice), expected };
  if (ex.type === "match" && answer.type === "match")
    return { correct: ex.pairs.every((p, i) => p.word === answer.words[i]), expected };
  const given = answer.type === "order" ? answer.tokens.join(" ") : answer.type === "cloze" ? answer.text : "";
  const g = normalize(given);
  if (expected.some((a) => normalize(a) === g)) return { correct: true, expected };
  const close = g && expected.find((a) => stripAccents(normalize(a)) === stripAccents(g));
  if (close) return { correct: true, expected, note: `Attention aux accents : on écrit « ${close} ».` };
  return { correct: false, expected };
}

export function expectedAnswers(ex: Exercise): string[] {
  switch (ex.type) {
    case "mcq": return ex.correct.map((i) => ex.options[i]!);
    case "order":
    case "cloze": return ex.answers;
    case "match": return ex.pairs.map((p) => p.word);
  }
}

/** Mélange stable : même exercice, même ordre à chaque affichage. */
export function shuffled<T>(items: T[], seed: string): T[] {
  let h = 2166136261;
  for (const c of seed) h = Math.imul(h ^ c.charCodeAt(0), 16777619);
  const out = [...items];
  for (let i = out.length - 1; i > 0; i--) {
    h = Math.imul(h ^ (h >>> 15), 2246822507) + 0x9e3779b9;
    const j = (h >>> 0) % (i + 1);
    [out[i], out[j]] = [out[j]!, out[i]!];
  }
  return out;
}
