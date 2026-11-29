import sql from "mssql";
import { toNamed, validDbName } from "./util";

// Every *.sql in migrations/ runs once, in file-name order, inside a transaction. Add a file for every schema change; never edit an applied one.
const MIGRATIONS = Object.entries(import.meta.glob("./migrations/*.sql", { query: "?raw", import: "default", eager: true }) as Record<string, string>)
  .sort(([a], [b]) => a.localeCompare(b));

const env = process.env;
const cfg = {
  server: env.TURNSYNC_DB_HOST || "localhost",
  port: Number(env.TURNSYNC_DB_PORT) || 1433,
  user: env.TURNSYNC_DB_USER || "sa",
  password: env.TURNSYNC_DB_PASSWORD || "TurnSync_Dev1!", // dev default, the same as docker-compose.yml
  database: env.TURNSYNC_DB_NAME || "turnsync",
  options: { trustServerCertificate: true }, // the dev container uses a self-signed certificate
};

async function open(): Promise<sql.ConnectionPool> {
  if (!validDbName(cfg.database)) throw new Error("TURNSYNC_DB_NAME may only contain letters, digits and _");
  const master = await new sql.ConnectionPool({ ...cfg, database: "master" }).connect();
  try { await master.request().batch(`IF DB_ID(N'${cfg.database}') IS NULL CREATE DATABASE [${cfg.database}]`); } finally { await master.close(); }
  const pool = await new sql.ConnectionPool({ ...cfg, pool: { max: 4 } }).connect();
  await pool.request().batch("IF OBJECT_ID(N'dbo._migrations') IS NULL CREATE TABLE _migrations (version INT PRIMARY KEY, applied_at DATETIME2 NOT NULL DEFAULT SYSUTCDATETIME())");
  const applied = (await pool.request().query("SELECT ISNULL(MAX(version), 0) AS v FROM _migrations")).recordset[0].v as number;
  for (const [file, body] of MIGRATIONS) {
    const version = parseInt(file.split("/").pop()!, 10);
    if (version <= applied) continue;
    await pool.request().batch(`SET XACT_ABORT ON;\nBEGIN TRAN;\n${body}\nINSERT INTO _migrations (version) VALUES (${version});\nCOMMIT;`)
      .catch((e) => { throw new Error(`migration ${version} failed: ${e.message}`); });
  }
  return pool;
}

let poolP: Promise<sql.ConnectionPool> | null = null;
const CONNECTION_LOST = new Set(["ECONNCLOSED", "ESOCKET", "ELOGIN", "ETIMEOUT", "ENOTOPEN", "ECONNREFUSED"]);

async function run(text: string, params: unknown[]) {
  poolP ??= open().catch((e) => { poolP = null; throw e; });
  try {
    const req = (await poolP).request();
    params.forEach((v, i) => req.input(`P${i + 1}`, v)); // mssql picks int / bigint / float / bit / nvarchar from the JS value
    return await req.query(toNamed(text));
  } catch (e) {
    if (CONNECTION_LOST.has((e as { code?: string }).code ?? "")) poolP = null; // a restarted container reconnects on the next call
    throw e;
  }
}

// T-SQL with $1, $2 … placeholders. BIGINT comes back from the driver as a string; times are epoch ms, which fit a JS number.
export async function select<T>(text: string, params: unknown[] = []): Promise<T[]> {
  const rs = (await run(text, params)).recordset ?? [];
  const big = Object.entries(rs.columns ?? {}).filter(([, c]) => c.type === sql.BigInt).map(([n]) => n);
  if (big.length) for (const row of rs as Record<string, unknown>[]) for (const n of big) if (row[n] != null) row[n] = Number(row[n]);
  return [...rs] as T[];
}

export async function execute(text: string, params: unknown[] = []) {
  return { rowsAffected: (await run(text, params)).rowsAffected.reduce((a, b) => a + b, 0) };
}
