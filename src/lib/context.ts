import path from "node:path";
import { loadConfig, type Config } from "./config";
import { pgliteDb, postgresDb, type Db } from "@/adapters/db";
import { RealTelegram, SimTelegram, type Telegram } from "@/adapters/telegram";
import { LocalStorage, SupabaseStorage, type Storage } from "@/adapters/storage";
import { ChatLlm, FakeLlm, type Llm } from "@/adapters/llm";
import { seedDemo } from "@/services/seed";

export type Ctx = { config: Config; db: Db; telegram: Telegram; storage: Storage; llm: Llm; now: () => Date };

/** Décalage d'horloge, réglable uniquement depuis le simulateur. */
export const simClock = { offsetMs: 0 };

async function build(): Promise<Ctx> {
  const config = loadConfig();
  const now = () => new Date(Date.now() + (config.simulated ? clock().offsetMs : 0));
  const db = config.databaseUrl ? await postgresDb(config.databaseUrl) : await pgliteDb(path.join(config.localDataDir, "pg"));
  const storage = config.supabaseUrl && config.supabaseKey
    ? new SupabaseStorage(config.supabaseUrl, config.supabaseKey)
    : new LocalStorage(path.join(config.localDataDir, "media"));
  const { llm: l } = config;
  if (l.provider !== "fake" && !l.apiKey) throw new Error("LLM_API_KEY manquante");
  const llm = l.provider === "fake" ? new FakeLlm() : new ChatLlm({ apiKey: l.apiKey!, model: l.model, baseUrl: l.baseUrl });
  const telegram = config.simulated ? new SimTelegram(now) : new RealTelegram(config.botToken);
  const ctx: Ctx = { config, db, telegram, storage, llm, now };
  if (config.simulated) await seedDemo(ctx);
  return ctx;
}

// Next peut charger ce module plusieurs fois : l'état partagé vit sur globalThis.
const g = globalThis as unknown as { __pit?: Promise<Ctx>; __pitClock?: typeof simClock };
export const clock = () => (g.__pitClock ??= simClock);
export function getCtx(): Promise<Ctx> {
  g.__pit ??= build().catch((e) => { g.__pit = undefined; throw e; });
  return g.__pit;
}
