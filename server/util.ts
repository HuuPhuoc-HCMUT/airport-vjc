// Pure helpers with no imports, so `node --test` can load them without a bundler.

// The database name is interpolated into CREATE DATABASE, so it must be a plain identifier.
export const validDbName = (n: string) => /^[A-Za-z0-9_]{1,64}$/.test(n);
