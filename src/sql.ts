import { invoke } from "@tauri-apps/api/core";

// Thin wrapper over the two Rust commands in src-tauri/src/db.rs. SQL is T-SQL with $1, $2 … placeholders.
export const select = <T>(sql: string, params: unknown[] = []) => invoke<T[]>("db_select", { sql, params });
export const execute = async (sql: string, params: unknown[] = []) => ({ rowsAffected: await invoke<number>("db_execute", { sql, params }) });
