import { readFileSync } from "node:fs";
import pg from "pg";
import { validDbName } from "./util";

// Every *.sql in migrations/ runs once, in file-name order, inside a transaction. Add a file for every schema change; never edit an applied one.
const MIGRATIONS = Object.entries(import.meta.glob("./migrations/*.sql", { query: "?raw", import: "default", eager: true }) as Record<string, string>)
  .sort(([a], [b]) => a.localeCompare(b));

pg.types.setTypeParser(20, Number); // BIGINT and COUNT(*) arrive as strings; times are epoch ms, which fit a JS number

const env = process.env;
// A hosted database (Neon, Supabase, Render, Azure) gives one connection string; locally the parts default to docker-compose.yml.
const url = env.TURNSYNC_DB_URL || "";
const parts = {
  host: env.TURNSYNC_DB_HOST || "localhost",
  port: Number(env.TURNSYNC_DB_PORT) || 5432,
  user: env.TURNSYNC_DB_USER || "postgres",
  password: env.TURNSYNC_DB_PASSWORD || "TurnSync_Dev1!", // dev default, the same as docker-compose.yml
  database: env.TURNSYNC_DB_NAME || "turnsync",
};

async function open(): Promise<pg.Pool> {
  if (!url) { // local: create the database on first run (a hosted one already exists)
    if (!validDbName(parts.database)) throw new Error("TURNSYNC_DB_NAME may only contain letters, digits and _");
    const admin = new pg.Client({ ...parts, database: "postgres" });
    await admin.connect();
    try {
      if (!(await admin.query("SELECT 1 FROM pg_database WHERE datname=$1", [parts.database])).rowCount)
        await admin.query(`CREATE DATABASE "${parts.database}"`);
    } finally { await admin.end(); }
  }
  // Hosted: TLS with certificate checks. Supabase signs with its own root CA (server/supabase-ca.crt), named by TURNSYNC_DB_CA_FILE.
  const ssl = env.TURNSYNC_DB_CA_FILE ? { ca: readFileSync(env.TURNSYNC_DB_CA_FILE, "utf8") } : true;
  const pool = new pg.Pool({ ...(url ? { connectionString: url, ssl } : parts), max: 4 });
  pool.on("error", () => {}); // an idle connection dropped by the server; the pool opens a new one on the next query
  const c = await pool.connect();
  try {
    await c.query("CREATE TABLE IF NOT EXISTS _migrations (version INT PRIMARY KEY, applied_at TIMESTAMPTZ NOT NULL DEFAULT now())");
    const applied = (await c.query("SELECT COALESCE(MAX(version), 0) AS v FROM _migrations")).rows[0].v as number;
    for (const [file, body] of MIGRATIONS) {
      const version = parseInt(file.split("/").pop()!, 10);
      if (version <= applied) continue;
      try {
        await c.query(`BEGIN;\n${body}\nINSERT INTO _migrations (version) VALUES (${version});\nCOMMIT;`);
      } catch (e) {
        await c.query("ROLLBACK").catch(() => {});
        throw new Error(`migration ${version} failed: ${(e as Error).message}`);
      }
    }
  } finally { c.release(); }
  return pool;
}

let poolP: Promise<pg.Pool> | null = null;

async function run(text: string, params: unknown[]) {
  poolP ??= open().catch((e) => { poolP = null; throw e; }); // a database that was down is retried on the next call
  return (await poolP).query(text, params);
}

// SQL with $1, $2 … placeholders, values always passed as parameters.
export async function select<T>(text: string, params: unknown[] = []): Promise<T[]> {
  return (await run(text, params)).rows as T[];
}

export async function execute(text: string, params: unknown[] = []) {
  return { rowsAffected: (await run(text, params)).rowCount ?? 0 };
}
