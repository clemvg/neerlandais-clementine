import type { Lesson } from "@/lib/lesson";
import w1 from "@/content/cuisine/1.json";
import w2 from "@/content/cuisine/2.json";
import w3 from "@/content/cuisine/3.json";

export type LlmTask = "themes" | "plan" | "lesson" | "revise" | "photo";
export type LlmRequest = {
  task: LlmTask;
  system: string;
  user: string;
  images?: { mime: string; bytes: Uint8Array }[];
  /** Mêmes informations sous forme structurée : seul le faux fournisseur les lit. */
  data: Record<string, any>;
};
export interface Llm { complete(req: LlmRequest): Promise<string> }

export class LlmError extends Error {
  constructor(public kind: "rate_limit" | "unavailable" | "config" | "invalid", message: string, public retryAfterMs = 0) {
    super(message);
  }
}

/** Mistral, ou tout service compatible (LLM_BASE_URL + LLM_MODEL). */
export class ChatLlm implements Llm {
  private last = 0;
  constructor(
    private cfg: { apiKey: string; model: string; baseUrl: string },
    private fetchFn: typeof fetch = fetch,
    private gapMs = 1300, // offre gratuite : environ 1 requête par seconde
  ) {}

  async complete(req: LlmRequest): Promise<string> {
    const wait = this.last + this.gapMs - Date.now();
    if (wait > 0) await new Promise((r) => setTimeout(r, wait));
    this.last = Date.now();
    const content = req.images?.length
      ? [{ type: "text", text: req.user }, ...req.images.map((i) => ({
          type: "image_url", image_url: { url: `data:${i.mime};base64,${Buffer.from(i.bytes).toString("base64")}` },
        }))]
      : req.user;
    let res: Response;
    try {
      res = await this.fetchFn(`${this.cfg.baseUrl.replace(/\/$/, "")}/chat/completions`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${this.cfg.apiKey}` },
        body: JSON.stringify({
          model: this.cfg.model, temperature: 0.4, max_tokens: 8000,
          response_format: { type: "json_object" },
          messages: [{ role: "system", content: req.system }, { role: "user", content }],
        }),
        signal: AbortSignal.timeout(70_000),
      });
    } catch { throw new LlmError("unavailable", "IA injoignable ou trop lente"); }
    if (res.status === 429) {
      const s = Number(res.headers.get("retry-after"));
      throw new LlmError("rate_limit", "Limite gratuite de l'IA atteinte", Number.isFinite(s) ? s * 1000 : 0);
    }
    if (res.status >= 500 || res.status === 408) throw new LlmError("unavailable", `IA en panne (${res.status})`);
    if (!res.ok) throw new LlmError("config", `L'IA refuse la requête (${res.status}) : vérifie LLM_API_KEY et LLM_MODEL`);
    const body = (await res.json().catch(() => null)) as any;
    const out = body?.choices?.[0]?.message?.content;
    if (typeof out !== "string" || !out) throw new LlmError("invalid", "Réponse vide de l'IA");
    return out;
  }
}

/** Fausse IA déterministe : réutilise de vraies leçons de cuisine. Ne comprend rien, mais respecte les formats. */
export class FakeLlm implements Llm {
  calls: LlmRequest[] = [];
  queue: (string | Error)[] = []; // réponses imposées par les tests
  async complete(req: LlmRequest): Promise<string> {
    this.calls.push(req);
    const forced = this.queue.shift();
    if (forced instanceof Error) throw forced;
    if (forced !== undefined) return forced;
    const d = req.data;
    const bank = [w1, w2, w3] as unknown as Lesson[];
    switch (req.task) {
      case "themes": {
        const ideas = d.ideas as { id: number; body: string }[];
        const titles = [...ideas.slice(0, 3).map((i) => ({ title: i.body.slice(0, 60).replace(/[\uD800-\uDBFF]$/, "") || "Une photo", why: "Tiré de vos idées", ideaIds: [i.id] })),
          { title: "Un week-end à Gand", why: "Pour parler de sorties", ideaIds: [] },
          { title: "Chez le médecin", why: "Utile au quotidien", ideaIds: [] },
          { title: "Prendre le train", why: "Pour voyager en Flandre", ideaIds: [] }];
        return JSON.stringify({ themes: titles.slice(0, 3) });
      }
      case "plan":
        return JSON.stringify({ angles: (d.dates as string[]).map((_, i) => ({ title: `${d.theme} · angle ${i + 1}`.slice(0, 80), focus: "Vocabulaire et phrases utiles" })) });
      case "lesson": {
        const l = bank[Number(d.index ?? 0) % bank.length]!;
        return JSON.stringify({ ...l, title: `[Simulation] ${d.angle}`.slice(0, 80), level: d.level });
      }
      case "revise": {
        const l = d.lesson as Lesson;
        return JSON.stringify({ ...l, intro: `${l.intro} (Corrigé selon la remarque : ${d.feedback})`.slice(0, 500) });
      }
      case "photo":
        return JSON.stringify({ description: "[Simulation] Photo ajoutée à la boîte à idées", nl: "de foto", fr: "la photo" });
    }
  }
}
