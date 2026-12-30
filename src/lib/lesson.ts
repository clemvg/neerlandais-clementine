import { z } from "zod";
import { isCatalogImage, mediaIdOf } from "./images";
import { normalize } from "./grading";

const text = (max: number) => z.string().trim().min(1).max(max);
const base = {
  id: z.string().max(60).default(""),
  prompt: text(300),       // consigne, en français
  explanation: text(600),  // correction expliquée, en français
  focus: text(80),         // point travaillé, sert aux « erreurs fréquentes »
};

const mcq = z.object({
  ...base, type: z.literal("mcq"),
  question: z.string().trim().max(300).default(""),
  options: z.array(text(120)).min(3).max(4),
  correct: z.array(z.number().int().min(0)).min(1),
});
const order = z.object({
  ...base, type: z.literal("order"),
  tokens: z.array(text(40)).min(3).max(14),
  answers: z.array(text(300)).min(1).max(6),
});
const cloze = z.object({
  ...base, type: z.literal("cloze"),
  text: text(300),         // contient exactement un ___
  hint: z.string().trim().max(160).default(""),
  answers: z.array(text(60)).min(1).max(8),
});
const match = z.object({
  ...base, type: z.literal("match"),
  pairs: z.array(z.object({ image: text(40), word: text(60) })).min(3).max(4),
});

export const exerciseSchema = z.discriminatedUnion("type", [mcq, order, cloze, match]).superRefine((ex, ctx) => {
  const fail = (message: string) => ctx.addIssue({ code: "custom", message });
  if (ex.type === "mcq") {
    if (new Set(ex.options.map(normalize)).size !== ex.options.length) fail("options en double");
    if (ex.correct.some((i) => i >= ex.options.length)) fail("correct pointe hors de options");
    if (new Set(ex.correct).size >= ex.options.length) fail("il faut au moins une mauvaise option");
  }
  if (ex.type === "cloze" && ex.text.split("___").length !== 2) fail("text doit contenir exactement un ___");
  if (ex.type === "order") {
    for (const a of ex.answers) if (!composable(ex.tokens, a)) fail(`« ${a} » ne peut pas être formée avec tokens`);
  }
  if (ex.type === "match") {
    if (new Set(ex.pairs.map((p) => normalize(p.word))).size !== ex.pairs.length) fail("mots en double");
    if (new Set(ex.pairs.map((p) => p.image)).size !== ex.pairs.length) fail("images en double");
    for (const p of ex.pairs)
      if (!isCatalogImage(p.image) && mediaIdOf(p.image) === null) fail(`image inconnue : ${p.image}`);
  }
});
export type Exercise = z.infer<typeof exerciseSchema>;

/** La phrase peut-elle être construite avec ces étiquettes, chacune utilisée au plus une fois ? */
function composable(tokens: string[], answer: string): boolean {
  const target = normalize(answer).split(" ");
  const chips = tokens.map((t) => normalize(t).split(" "));
  const search = (pos: number, used: number): boolean => {
    if (pos === target.length) return true;
    return chips.some((c, i) =>
      !(used & (1 << i)) && c.every((w, k) => target[pos + k] === w) && search(pos + c.length, used | (1 << i)));
  };
  return search(0, 0);
}

export const LESSON_MIN = 10;
export const LESSON_MAX = 12;

export const lessonSchema = z.object({
  title: text(80),
  intro: text(500),
  level: z.enum(["A1", "A2", "B1", "B2"]),
  vocabulary: z.array(z.object({ nl: text(80), fr: text(120) })).min(3).max(12),
  exercises: z.array(exerciseSchema).min(LESSON_MIN).max(LESSON_MAX),
}).superRefine((l, ctx) => {
  if (new Set(l.exercises.map((e) => e.type)).size < 3)
    ctx.addIssue({ code: "custom", message: "il faut au moins 3 types d'exercices différents" });
});
export type Lesson = z.infer<typeof lessonSchema>;
export type Level = Lesson["level"];

/** Les leçons de révision peuvent être plus courtes au tout début (peu de matière). */
export type LessonContent = Lesson;

export type Answer =
  | { type: "mcq"; choice: number }
  | { type: "order"; tokens: string[] }
  | { type: "cloze"; text: string }
  | { type: "match"; words: string[] }; // words[i] = mot associé à pairs[i]

export const answerSchema = z.discriminatedUnion("type", [
  z.object({ type: z.literal("mcq"), choice: z.number().int().min(0).max(10) }),
  z.object({ type: z.literal("order"), tokens: z.array(z.string().max(60)).max(20) }),
  z.object({ type: z.literal("cloze"), text: z.string().max(200) }),
  z.object({ type: z.literal("match"), words: z.array(z.string().max(80)).max(6) }),
]);

export function zodMessage(e: z.ZodError): string {
  return e.issues.slice(0, 12).map((i) => `${i.path.join(".") || "racine"} : ${i.message}`).join("\n");
}

/** Identifiants stables, attribués par le serveur et jamais par l'IA. */
export function withIds(lesson: Lesson, prefix: string): Lesson {
  return { ...lesson, exercises: lesson.exercises.map((e, i) => ({ ...e, id: `${prefix}-${i + 1}` })) };
}
