import { describe, expect, it } from "vitest";
import fs from "node:fs";
import { lessonSchema,  } from "@/lib/lesson";
import { grade, normalize, shuffled } from "@/lib/grading";
import { right } from "./helpers";

const files = [...[1, 2, 3, 4, 5, 6, 7].map((n) => `src/content/cuisine/${n}.json`), "src/content/secours.json"];

describe("contenu livré", () => {
  it.each(files)("%s est valide", (f) => {
    const l = lessonSchema.parse(JSON.parse(fs.readFileSync(f, "utf8")));
    expect(new Set(l.exercises.map((e) => e.type)).size).toBe(4);
    for (const e of l.exercises) {
      expect(grade(e, right(e)).correct).toBe(true);
      // Le mélange affiché ne doit pas donner la solution
      if (e.type === "order") {
        const id = `x-${f}-${e.prompt}`;
        expect(e.answers.map(normalize)).not.toContain(normalize(shuffled(e.tokens, id).join(" ")));
      }
    }
    const firsts = l.exercises.filter((e) => e.type === "mcq").map((e) => e.correct[0]);
    expect(new Set(firsts).size).toBeGreaterThan(1);
  });
});
