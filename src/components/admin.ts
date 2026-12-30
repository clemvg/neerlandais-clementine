import type { Exercise } from "@/lib/lesson";
export const STATUS = { draft: "À valider", approved: "Validée", missed: "Non envoyée" } as const;
export const TYPES = { mcq: "QCM", order: "Phrase à remettre en ordre", cloze: "Texte à trous", match: "Images et mots" } as const;
export const longDate = (d: string) => new Intl.DateTimeFormat("fr-BE", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" }).format(new Date(`${d}T12:00:00Z`));
export function exerciseSummary(e: Exercise): string {
  switch (e.type) {
    case "mcq": return `${e.prompt} → ${e.correct.map((i) => e.options[i]).join(" / ")}`;
    case "order": return e.answers[0]!;
    case "cloze": return e.text.replace("___", `[${e.answers.join(" / ")}]`);
    case "match": return e.pairs.map((p) => p.word).join(", ");
  }
}
