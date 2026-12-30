import fs from "node:fs";
import path from "node:path";

/** Interface minimale : le même SQL tourne sur Supabase (postgres.js) et en local (PGlite). */
export interface Db {
  q<T = Record<string, any>>(sql: string, params?: unknown[]): Promise<T[]>;
  tx<T>(fn: (db: Db) => Promise<T>): Promise<T>;
  close(): Promise<void>;
}

/** Les JSON sont passés en texte ($1::text::jsonb) : même comportement avec les deux pilotes. */
export const json = (v: unknown) => JSON.stringify(v);

const migrationFile = () => path.join(process.cwd(), "supabase/migrations/0001_init.sql");

export async function migrate(db: Db, exec: (sql: string) => Promise<unknown>): Promise<boolean> {
  const [r] = await db.q<{ t: string | null }>("select to_regclass('public.settings')::text as t");
  if (r?.t) return false;
  await exec(fs.readFileSync(migrationFile(), "utf8"));
  return true;
}

export async function pgliteDb(dir?: string): Promise<Db> {
  const { PGlite } = await import("@electric-sql/pglite");
  if (dir) fs.mkdirSync(path.dirname(dir), { recursive: true });
  const pg = await PGlite.create(dir ?? "memory://", { parsers: { 1082: (v: string) => v } });
  type Q = { query(sql: string, p?: unknown[]): Promise<{ rows: unknown[] }> };
  const wrap = (c: Q, root: boolean): Db => ({
    q: async <T,>(sql: string, params: unknown[] = []) => (await c.query(sql, params)).rows as T[],
    tx: (fn) => (root ? pg.transaction((t) => fn(wrap(t as Q, false))) as Promise<any> : fn(wrap(c, false))),
    close: () => pg.close(),
  });
  const db = wrap(pg as unknown as Q, true);
  await migrate(db, (sql) => pg.exec(sql));
  return db;
}

export async function postgresDb(url: string): Promise<Db & { exec(sql: string): Promise<unknown> }> {
  const { default: postgres } = await import("postgres");
  const local = /@(localhost|127\.0\.0\.1)[:/]/.test(url);
  const sql = postgres(url, {
    prepare: false, // requis par le pooler Supabase en mode transaction
    max: 3, idle_timeout: 20, connect_timeout: 10,
    ssl: local ? false : "require",
    types: { date: { to: 1082, from: [1082], serialize: (x: string) => x, parse: (x: string) => x } },
  });
  type U = { unsafe(q: string, p?: any[]): Promise<any> };
  const wrap = (c: U, root: boolean): Db => ({
    q: async <T,>(text: string, params: unknown[] = []) => [...(await c.unsafe(text, params as any[]))] as T[],
    tx: (fn) => (root ? (sql.begin((t) => fn(wrap(t as unknown as U, false))) as Promise<any>) : fn(wrap(c, false))),
    close: () => sql.end({ timeout: 5 }),
  });
  return { ...wrap(sql as unknown as U, true), exec: (text) => sql.unsafe(text) };
}
