// Pure helpers with no imports, so `node --test` can load them without a bundler.

// $1 → @P1 (SQL text of ours only; user data always travels as parameters)
export const toNamed = (sql: string) => sql.replace(/\$(\d)/g, "@P$1");

// The database name is interpolated into CREATE DATABASE, so it must be a plain identifier.
export const validDbName = (n: string) => /^[A-Za-z0-9_]{1,64}$/.test(n);
