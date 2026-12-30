import { loadConfig } from "@/lib/config";
import { postgresDb } from "@/adapters/db";

export function databaseUrl(): string {
  const url = process.env.DATABASE_URL?.trim();
  if (!url) { console.error("DATABASE_URL manque dans .env.local (voir SETUP.md)."); process.exit(1); }
  return url;
}
export const openDb = () => postgresDb(databaseUrl());
export { loadConfig };
