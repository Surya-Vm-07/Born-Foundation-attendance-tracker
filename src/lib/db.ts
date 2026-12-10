import "server-only";
import { Pool, types, type PoolClient, type QueryResultRow } from "pg";

// DATE stays "YYYY-MM-DD" — never a JS Date (prevents IST/UTC midnight rollover).
types.setTypeParser(1082, (v) => v);
// int8 (count/bigserial) -> number. Safe: our values are far below 2^53.
types.setTypeParser(20, (v) => Number(v));
// numeric -> number
types.setTypeParser(1700, (v) => Number(v));

export type Role = "ADMIN" | "FACULTY" | "STUDENT" | "PARENT";
export type DbRole = Role | "SYSTEM";

export interface Actor {
  userId: string | null;
  role: DbRole;
}

export const SYSTEM_ACTOR: Actor = { userId: null, role: "SYSTEM" };

function makePool(): Pool {
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error("DATABASE_URL is not set");
  const sslMode = process.env.PG_SSL; // "require" | "no-verify" | undefined
  return new Pool({
    connectionString: url,
    max: Number(process.env.PG_POOL_MAX ?? 5),
    idleTimeoutMillis: 10_000,
    connectionTimeoutMillis: 10_000,
    ssl:
      sslMode === "no-verify"
        ? { rejectUnauthorized: false }
        : sslMode === "require"
          ? { rejectUnauthorized: true, ca: process.env.PG_SSL_CA || undefined }
          : undefined,
  });
}

const g = globalThis as unknown as { __bornPool?: Pool };
export function pool(): Pool {
  if (!g.__bornPool) g.__bornPool = makePool();
  return g.__bornPool;
}

export interface Db {
  many<T extends QueryResultRow>(sql: string, params?: unknown[]): Promise<T[]>;
  one<T extends QueryResultRow>(sql: string, params?: unknown[]): Promise<T>;
  maybe<T extends QueryResultRow>(sql: string, params?: unknown[]): Promise<T | null>;
  exec(sql: string, params?: unknown[]): Promise<number>;
}

function wrap(client: PoolClient): Db {
  return {
    async many(sql, params) {
      return (await client.query(sql, params as unknown[])).rows;
    },
    async one(sql, params) {
      const r = await client.query(sql, params as unknown[]);
      if (r.rows.length !== 1) throw new Error(`Expected 1 row, got ${r.rows.length}`);
      return r.rows[0];
    },
    async maybe(sql, params) {
      const r = await client.query(sql, params as unknown[]);
      return r.rows[0] ?? null;
    },
    async exec(sql, params) {
      return (await client.query(sql, params as unknown[])).rowCount ?? 0;
    },
  };
}

/**
 * Run `fn` in one transaction with the caller's identity bound for Row Level
 * Security. set_config(..., true) is transaction-local, so it is safe with
 * transaction-mode poolers (Supabase/pgbouncer) and never leaks between requests.
 */
export async function withRls<T>(actor: Actor, fn: (db: Db) => Promise<T>): Promise<T> {
  const client = await pool().connect();
  try {
    await client.query("BEGIN");
    await client.query(
      "SELECT set_config('app.user_id', $1, true), set_config('app.role', $2, true), set_config('TimeZone', 'Asia/Kolkata', true)",
      [actor.userId ?? "", actor.role],
    );
    const out = await fn(wrap(client));
    await client.query("COMMIT");
    return out;
  } catch (e) {
    await client.query("ROLLBACK").catch(() => undefined);
    throw e;
  } finally {
    client.release();
  }
}

/** No identity bound: only SECURITY DEFINER auth functions are usable. */
export async function withAnon<T>(fn: (db: Db) => Promise<T>): Promise<T> {
  return withRls({ userId: null, role: "" as DbRole }, fn);
}

export function isPgError(e: unknown): e is { code: string; constraint?: string; message: string } {
  return typeof e === "object" && e !== null && "code" in e && typeof (e as { code: unknown }).code === "string";
}
