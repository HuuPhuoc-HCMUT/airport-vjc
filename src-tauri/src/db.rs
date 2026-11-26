// SQL Server access for the webview: two generic commands (select / execute) over one lazily opened connection.
// The frontend writes T-SQL with $1, $2 … placeholders; they become @P1, @P2 … here.
use serde::{Deserialize, Serialize};
use serde_json::{json, Map, Value};
use std::path::PathBuf;
use tauri::{AppHandle, Manager, State};
use tiberius::{AuthMethod, Client, ColumnData, Config, Query};
use tokio::{net::TcpStream, sync::Mutex};
use tokio_util::compat::{Compat, TokioAsyncWriteCompatExt};

type Conn = Client<Compat<TcpStream>>;

// Applied in order, once each, inside a transaction. Add a file and a line here for every schema change.
const MIGRATIONS: &[(i32, &str)] = &[
    (1, include_str!("../migrations/001_initial.sql")),
    (2, include_str!("../migrations/002_users.sql")),
];

#[derive(Default)]
pub struct Db(Mutex<Option<Conn>>);

#[derive(Clone, Serialize, Deserialize)]
pub struct DbConfig {
    pub host: String,
    pub port: u16,
    pub user: String,
    pub password: String,
    pub database: String,
}

// An Android emulator reaches the computer running it at 10.0.2.2; everywhere else (desktop, iOS simulator) it is localhost.
// shortcut: the default password matches docker-compose.yml for local dev; set your own in Server settings or TURNSYNC_DB_PASSWORD.
fn defaults() -> DbConfig {
    DbConfig {
        host: if cfg!(target_os = "android") { "10.0.2.2" } else { "localhost" }.into(),
        port: 1433,
        user: "sa".into(),
        password: "TurnSync_Dev1!".into(),
        database: "turnsync".into(),
    }
}

fn config_path(app: &AppHandle) -> Result<PathBuf, String> {
    Ok(app.path().app_config_dir().map_err(err)?.join("db.json"))
}

// Order: built-in defaults, then the file saved from the Server settings screen, then TURNSYNC_DB_* variables (desktop dev override).
fn load_config(app: &AppHandle) -> DbConfig {
    let mut c = std::fs::read_to_string(config_path(app).unwrap_or_default())
        .ok()
        .and_then(|t| serde_json::from_str::<DbConfig>(&t).ok())
        .unwrap_or_else(defaults);
    let var = |k: &str| std::env::var(k).ok().filter(|v| !v.is_empty());
    if let Some(v) = var("TURNSYNC_DB_HOST") { c.host = v; }
    if let Some(v) = var("TURNSYNC_DB_PORT").and_then(|v| v.parse().ok()) { c.port = v; }
    if let Some(v) = var("TURNSYNC_DB_USER") { c.user = v; }
    if let Some(v) = var("TURNSYNC_DB_PASSWORD") { c.password = v; }
    if let Some(v) = var("TURNSYNC_DB_NAME") { c.database = v; }
    c
}

fn validate(host: &str, port: u16, user: &str, database: &str) -> Result<(), String> {
    if host.is_empty() || host.len() > 253 || !host.chars().all(|c| c.is_ascii_alphanumeric() || matches!(c, '.' | '-' | ':')) {
        return Err("Host: letters, digits, . - : only (name or IP address)".into());
    }
    if port == 0 {
        return Err("Port must be between 1 and 65535".into());
    }
    if user.is_empty() || user.len() > 128 {
        return Err("User must not be empty".into());
    }
    if database.is_empty() || !database.chars().all(|c| c.is_ascii_alphanumeric() || c == '_') {
        return Err("Database name may only contain letters, digits and _".into());
    }
    Ok(())
}

fn err(e: impl std::fmt::Display) -> String {
    e.to_string()
}

async fn connect(c: &DbConfig, database: &str) -> Result<Conn, String> {
    let mut cfg = Config::new();
    cfg.host(c.host.clone());
    cfg.port(c.port);
    cfg.authentication(AuthMethod::sql_server(c.user.clone(), c.password.clone()));
    cfg.database(database);
    // shortcut: trusts the server certificate because the dev container is self-signed; use a real certificate in production.
    cfg.trust_cert();
    let tcp = TcpStream::connect(cfg.get_addr())
        .await
        .map_err(|e| format!("Cannot reach SQL Server at {}: {e}. Check the server is running and the address in Server settings.", cfg.get_addr()))?;
    tcp.set_nodelay(true).map_err(err)?;
    Client::connect(cfg, tcp.compat_write()).await.map_err(err)
}

async fn run_batch(c: &mut Conn, sql: &str) -> Result<(), String> {
    c.simple_query(sql).await.map_err(err)?.into_results().await.map_err(err)?;
    Ok(())
}

async fn open(cfg: &DbConfig) -> Result<Conn, String> {
    let db = cfg.database.clone();
    validate(&cfg.host, cfg.port, &cfg.user, &db)?;
    let mut master = connect(cfg, "master").await?;
    run_batch(&mut master, &format!("IF DB_ID(N'{db}') IS NULL CREATE DATABASE [{db}]")).await?;
    drop(master);

    let mut c = connect(cfg, &db).await?;
    run_batch(
        &mut c,
        "IF OBJECT_ID(N'dbo._migrations') IS NULL CREATE TABLE _migrations (version INT PRIMARY KEY, applied_at DATETIME2 NOT NULL DEFAULT SYSUTCDATETIME())",
    )
    .await?;
    let row = c
        .simple_query("SELECT ISNULL(MAX(version), 0) FROM _migrations")
        .await
        .map_err(err)?
        .into_row()
        .await
        .map_err(err)?;
    let applied: i32 = row.and_then(|r| r.get(0)).unwrap_or(0);
    for (version, sql) in MIGRATIONS.iter().filter(|(v, _)| *v > applied) {
        run_batch(
            &mut c,
            &format!("SET XACT_ABORT ON;\nBEGIN TRAN;\n{sql}\nINSERT INTO _migrations (version) VALUES ({version});\nCOMMIT;"),
        )
        .await
        .map_err(|e| format!("migration {version} failed: {e}"))?;
    }
    Ok(c)
}

// $1 → @P1 (SQL text of ours only; user data always travels as parameters)
fn to_named(sql: &str) -> String {
    let mut out = String::with_capacity(sql.len() + 8);
    let mut chars = sql.chars().peekable();
    while let Some(ch) = chars.next() {
        if ch == '$' && chars.peek().is_some_and(|c| c.is_ascii_digit()) {
            out.push_str("@P");
        } else {
            out.push(ch);
        }
    }
    out
}

fn query<'a>(sql: &'a str, params: &[Value]) -> Result<Query<'a>, String> {
    let mut q = Query::new(to_named(sql));
    for p in params {
        match p {
            Value::Null => q.bind(Option::<String>::None),
            Value::Bool(b) => q.bind(*b),
            Value::Number(n) => match n.as_i64() {
                Some(i) => q.bind(i),
                None => q.bind(n.as_f64().ok_or("number out of range")?),
            },
            Value::String(s) => q.bind(s.clone()),
            other => return Err(format!("unsupported parameter {other}")),
        }
    }
    Ok(q)
}

fn cell(d: ColumnData<'_>) -> Result<Value, String> {
    Ok(match d {
        ColumnData::U8(v) => json!(v),
        ColumnData::I16(v) => json!(v),
        ColumnData::I32(v) => json!(v),
        ColumnData::I64(v) => json!(v),
        ColumnData::F32(v) => json!(v),
        ColumnData::F64(v) => json!(v),
        ColumnData::Bit(v) => json!(v),
        ColumnData::String(v) => json!(v.map(|s| s.into_owned())),
        ColumnData::Numeric(v) => json!(v.map(|n| n.value() as f64 / 10f64.powi(n.scale() as i32))),
        other => return Err(format!("unsupported column type {other:?}")),
    })
}

async fn select_on(c: &mut Conn, sql: &str, params: &[Value]) -> Result<Vec<Value>, String> {
    let rows = query(sql, params)?.query(c).await.map_err(err)?.into_first_result().await.map_err(err)?;
    rows.into_iter()
        .map(|row| {
            let names: Vec<String> = row.columns().iter().map(|c| c.name().to_string()).collect();
            let mut m = Map::new();
            for (name, data) in names.into_iter().zip(row.into_iter()) {
                m.insert(name, cell(data)?);
            }
            Ok(Value::Object(m))
        })
        .collect()
}

async fn execute_on(c: &mut Conn, sql: &str, params: &[Value]) -> Result<u64, String> {
    Ok(query(sql, params)?.execute(c).await.map_err(err)?.total())
}

// A failed call drops the connection so the next call reconnects (covers a restarted container).
#[tauri::command]
pub async fn db_select(app: AppHandle, db: State<'_, Db>, sql: String, params: Vec<Value>) -> Result<Vec<Value>, String> {
    let mut g = db.0.lock().await;
    if g.is_none() {
        *g = Some(open(&load_config(&app)).await.inspect_err(|e| eprintln!("db open failed: {e}"))?);
    }
    let r = select_on(g.as_mut().unwrap(), &sql, &params).await;
    if let Err(e) = &r {
        eprintln!("db_select failed: {e}");
        *g = None;
    }
    r
}

#[tauri::command]
pub async fn db_execute(app: AppHandle, db: State<'_, Db>, sql: String, params: Vec<Value>) -> Result<u64, String> {
    let mut g = db.0.lock().await;
    if g.is_none() {
        *g = Some(open(&load_config(&app)).await.inspect_err(|e| eprintln!("db open failed: {e}"))?);
    }
    let r = execute_on(g.as_mut().unwrap(), &sql, &params).await;
    if let Err(e) = &r {
        eprintln!("db_execute failed: {e}");
        *g = None;
    }
    r
}

#[derive(Serialize)]
pub struct ConfigView {
    host: String,
    port: u16,
    user: String,
    database: String,
}

// The password is never sent back to the webview.
#[tauri::command]
pub fn db_config_get(app: AppHandle) -> ConfigView {
    let c = load_config(&app);
    ConfigView { host: c.host, port: c.port, user: c.user, database: c.database }
}

// An empty password keeps the saved one. The open connection is dropped so the next query uses the new settings.
// shortcut: the password is stored as plain text in the app's private config folder; use the Keychain / Keystore before shipping to real devices.
#[tauri::command]
pub async fn db_config_set(
    app: AppHandle,
    db: State<'_, Db>,
    host: String,
    port: u16,
    user: String,
    password: String,
    database: String,
) -> Result<(), String> {
    let (host, user, database) = (host.trim().to_string(), user.trim().to_string(), database.trim().to_string());
    validate(&host, port, &user, &database)?;
    let password = if password.is_empty() { load_config(&app).password } else { password };
    let path = config_path(&app)?;
    std::fs::create_dir_all(path.parent().ok_or("no config folder")?).map_err(err)?;
    let text = serde_json::to_string_pretty(&DbConfig { host, port, user, password, database }).map_err(err)?;
    std::fs::write(&path, text).map_err(err)?;
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        std::fs::set_permissions(&path, std::fs::Permissions::from_mode(0o600)).map_err(err)?;
    }
    *db.0.lock().await = None;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::validate;

    use super::to_named;

    #[test]
    fn placeholders_become_named_parameters() {
        assert_eq!(to_named("UPDATE t SET a=$1, b=$12 WHERE c=$2"), "UPDATE t SET a=@P1, b=@P12 WHERE c=@P2");
        assert_eq!(to_named("SELECT '$' AS cash"), "SELECT '$' AS cash");
    }

    #[test]
    fn settings_are_validated() {
        assert!(validate("localhost", 1433, "sa", "turnsync").is_ok());
        assert!(validate("192.168.1.20", 1433, "sa", "turnsync").is_ok());
        assert!(validate("db.example.com", 1433, "sa", "turnsync").is_ok());
        for host in ["", "bad host", "a;b", "x'y"] {
            assert!(validate(host, 1433, "sa", "turnsync").is_err(), "{host}");
        }
        assert!(validate("localhost", 0, "sa", "turnsync").is_err());
        assert!(validate("localhost", 1433, "", "turnsync").is_err());
        assert!(validate("localhost", 1433, "sa", "turn sync").is_err());
        assert!(validate("localhost", 1433, "sa", "x]; DROP").is_err());
    }
}
