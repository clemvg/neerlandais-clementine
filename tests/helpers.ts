import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { migrate, pgliteDb, postgresDb, type Db } from "@/adapters/db";
import { SimTelegram } from "@/adapters/telegram";
import { FakeLlm } from "@/adapters/llm";
import { LocalStorage } from "@/adapters/storage";
import { fromBrussels } from "@/lib/time";
import type { Ctx } from "@/lib/context";
import type { TgUpdate } from "@/services/bot";
import { handleUpdate } from "@/services/bot";
import type { Answer, Exercise } from "@/lib/lesson";

export const ADMIN = 1001, STUDENT = 2002;
export type TestCtx = Omit<Ctx, "telegram" | "llm"> & { telegram: SimTelegram; llm: FakeLlm; at(date: string, time: string): void; plus(min: number): void };

/** Une base par fichier de test, vidée entre les tests. TEST_DATABASE_URL (avec %) = vrai Postgres, une base par processus. */
let shared: Promise<Db> | undefined;
async function open(): Promise<Db> {
  const url = process.env.TEST_DATABASE_URL?.replace("%", String(Number(process.env.VITEST_POOL_ID ?? 1)));
  if (!url) return pgliteDb();
  const p = await postgresDb(url);
  await p.exec("drop schema public cascade; create schema public;");
  await migrate(p, p.exec);
  return p;
}
async function freshDb(): Promise<Db> {
  const db = await (shared ??= open());
  const tables = await db.q<{ t: string }>("select tablename as t from pg_tables where schemaname = 'public'");
  await db.q(`truncate ${tables.map((x) => `"${x.t}"`).join(", ")} restart identity cascade`);
  return db;
}

export async function testCtx(): Promise<TestCtx> {
  let now = fromBrussels("2027-01-04", "07:00"); // un lundi
  const db = await freshDb();
  return {
    config: {
      simulated: true, botToken: "123:test", adminId: ADMIN, studentId: STUDENT, studentName: "Clémentine", appUrl: "https://pit.test",
      cronSecret: "s", databaseUrl: undefined, localDataDir: "", supabaseUrl: undefined, supabaseKey: undefined,
      llm: { provider: "fake", apiKey: undefined, model: "", baseUrl: "" },
    },
    db, telegram: new SimTelegram(() => now), llm: new FakeLlm(),
    storage: new LocalStorage(fs.mkdtempSync(path.join(os.tmpdir(), "pit-"))),
    now: () => now,
    at: (d, t) => { now = fromBrussels(d, t); },
    plus: (m) => { now = new Date(now.getTime() + m * 60_000); },
  };
}

let update = 1;
export const text = (ctx: Ctx, from: number, t: string) =>
  handleUpdate(ctx, { update_id: update++, message: { message_id: 1, from: { id: from }, chat: { id: from, type: "private" }, text: t } });
export const raw = (ctx: Ctx, u: Omit<TgUpdate, "update_id">, id = update++) => handleUpdate(ctx, { update_id: id, ...u });
export const press = (ctx: Ctx, from: number, data: string) =>
  handleUpdate(ctx, { update_id: update++, callback_query: { id: "cb", from: { id: from }, data, message: { chat: { id: from, type: "private" } } } });

/** Appuie sur le bouton visible dont le texte contient `label`, dans le dernier message qui en a un. */
export async function click(ctx: TestCtx, from: number, label: string) {
  for (const m of [...ctx.telegram.messages].reverse()) {
    if (m.chatId !== from) continue;
    const b = m.keyboard?.flat().find((x) => x.text.includes(label) && x.data);
    if (b) return press(ctx, from, b.data!);
  }
  throw new Error(`bouton introuvable : ${label}`);
}
export const last = (ctx: TestCtx, chat: number) => ctx.telegram.messages.filter((m) => m.chatId === chat && m.from === "bot").at(-1)?.text ?? "";
export const count = (ctx: TestCtx, chat: number) => ctx.telegram.messages.filter((m) => m.chatId === chat && m.from === "bot").length;

export function right(ex: Exercise): Answer {
  if (ex.type === "mcq") return { type: "mcq", choice: ex.correct[0]! };
  if (ex.type === "order") return { type: "order", tokens: ex.answers[0]!.split(" ") };
  if (ex.type === "cloze") return { type: "cloze", text: ex.answers[0]! };
  return { type: "match", words: ex.pairs.map((p) => p.word) };
}
export function wrong(ex: Exercise): Answer {
  if (ex.type === "mcq") return { type: "mcq", choice: ex.options.findIndex((_, i) => !ex.correct.includes(i)) };
  if (ex.type === "order") return { type: "order", tokens: ["fout"] };
  if (ex.type === "cloze") return { type: "cloze", text: "fout" };
  return { type: "match", words: [...ex.pairs.map((p) => p.word)].reverse() };
}
