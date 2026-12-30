/** Toute la configuration vient d'ici. Aucune clé = simulation locale. */
const env = (k: string) => process.env[k]?.trim() || undefined;

export type Config = ReturnType<typeof loadConfig>;

export function loadConfig() {
  const hosted = Boolean(env("VERCEL"));
  const token = env("TELEGRAM_BOT_TOKEN");
  const simulated = !token && !hosted;
  if (!token && hosted) throw new Error("TELEGRAM_BOT_TOKEN manquant");
  const need = (k: string, sim: string) => {
    const v = env(k);
    if (!v && !simulated) throw new Error(`Variable d'environnement manquante : ${k}`);
    return v ?? sim;
  };
  const id = (k: string, sim: string) => {
    const n = Number(need(k, sim));
    if (!Number.isSafeInteger(n) || n <= 0) throw new Error(`${k} doit être un identifiant Telegram numérique`);
    return n;
  };
  const adminId = id("ADMIN_TELEGRAM_ID", "1001");
  const studentId = id("STUDENT_TELEGRAM_ID", "2002");
  if (adminId === studentId) throw new Error("ADMIN_TELEGRAM_ID et STUDENT_TELEGRAM_ID doivent être différents");
  return {
    simulated,
    botToken: token ?? "0:simulation-locale",
    adminId, studentId,
    studentName: env("STUDENT_NAME") ?? "Clémentine",
    appUrl: need("APP_URL", "http://localhost:3000").replace(/\/$/, ""),
    cronSecret: need("CRON_SECRET", "cron-local"),
    databaseUrl: hosted || !simulated ? need("DATABASE_URL", "") : env("DATABASE_URL"),
    localDataDir: env("LOCAL_DATA_DIR") ?? ".data",
    supabaseUrl: env("SUPABASE_URL"),
    supabaseKey: env("SUPABASE_SECRET_KEY"),
    llm: {
      provider: env("LLM_PROVIDER") ?? (env("LLM_API_KEY") ? "mistral" : "fake"),
      apiKey: env("LLM_API_KEY"),
      model: env("LLM_MODEL") ?? "mistral-medium-latest",
      baseUrl: env("LLM_BASE_URL") ?? "https://api.mistral.ai/v1",
    },
  };
}
