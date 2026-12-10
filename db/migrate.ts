/**
 * Applies db/migrations/*.sql in order as the database OWNER and creates/updates
 * the low-privilege runtime role taken from DATABASE_URL.
 *
 *   npm run db:migrate
 *
 * Env: DATABASE_OWNER_URL (owner/superuser), DATABASE_URL (runtime role, e.g. born_app).
 */
import "dotenv/config";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { Client } from "pg";

async function main() {
  const ownerUrl = process.env.DATABASE_OWNER_URL;
  const appUrl = process.env.DATABASE_URL;
  if (!ownerUrl || !appUrl) throw new Error("Set DATABASE_OWNER_URL and DATABASE_URL");

  const app = new URL(appUrl);
  // Supabase pooler user names look like "born_app.<project-ref>"; the Postgres role is the part before the dot.
  const appRole = decodeURIComponent(app.username).split(".")[0];
  const appPassword = decodeURIComponent(app.password);
  if (appRole !== "born_app") throw new Error(`DATABASE_URL must connect as role born_app (got "${appRole}") — RLS policies target that role.`);
  if (appPassword.length < 16) throw new Error("Use a born_app password of at least 16 characters.");

  const db = new Client({
    connectionString: ownerUrl,
    ssl: process.env.PG_SSL === "no-verify" ? { rejectUnauthorized: false } : process.env.PG_SSL === "require" ? true : undefined,
  });
  await db.connect();
  try {
    await db.query(`CREATE TABLE IF NOT EXISTS schema_migrations (name text PRIMARY KEY, applied_at timestamptz NOT NULL DEFAULT now())`);

    const exists = await db.query("SELECT 1 FROM pg_roles WHERE rolname = $1", [appRole]);
    const pw = db.escapeLiteral(appPassword);
    if (exists.rowCount === 0) {
      await db.query(`CREATE ROLE born_app LOGIN PASSWORD ${pw} NOSUPERUSER NOBYPASSRLS NOCREATEDB NOCREATEROLE`);
      console.log("created role born_app");
    } else {
      await db.query(`ALTER ROLE born_app LOGIN PASSWORD ${pw} NOSUPERUSER NOBYPASSRLS`);
    }

    const dir = join(process.cwd(), "db", "migrations");
    const files = readdirSync(dir).filter((f) => f.endsWith(".sql")).sort();
    const done = new Set((await db.query("SELECT name FROM schema_migrations")).rows.map((r) => r.name));
    const force = process.argv.includes("--reapply");
    for (const f of files) {
      if (done.has(f) && !force) continue;
      const sql = readFileSync(join(dir, f), "utf8");
      await db.query("BEGIN");
      try {
        await db.query(sql);
        await db.query("INSERT INTO schema_migrations (name) VALUES ($1) ON CONFLICT (name) DO UPDATE SET applied_at = now()", [f]);
        await db.query("COMMIT");
        console.log(`applied ${f}`);
      } catch (e) {
        await db.query("ROLLBACK");
        throw new Error(`${f} failed: ${(e as Error).message}`);
      }
    }
    console.log("migrations up to date");
  } finally {
    await db.end();
  }
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
