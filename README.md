# VJ TurnSync

Web app (React + a small Node server + **SQL Server**, with an optional Tauri desktop window) for the turnaround system proposed in the Vietjet report. Staged build plan: [PLAN.md](PLAN.md).

```bash
docker compose up -d      # SQL Server 2022 on localhost:1433 (first start takes ~1 min)
pnpm install
pnpm dev                  # web app + API at http://localhost:1420; creates the `turnsync` database and applies migrations
pnpm build && pnpm start  # production: one Node process serves the web app and /api on :8080 (PORT, HOST to change)
pnpm test                 # logic + server tests (no database needed)
pnpm tauri dev            # optional desktop window around the same web app (needs Rust)
```

Needs Node 22 and Docker. The browser never talks to SQL Server: it calls `/api/<name>` on the Node server (`server/`), which checks the session and role, runs the SQL and the TOBT engine. Serve it over HTTPS in production (the session cookie gets `Secure` behind `X-Forwarded-Proto: https`). `docker-compose.yml` sets `ACCEPT_EULA=Y` (SQL Server Developer edition, development use only) and runs the amd64 image through emulation on Apple Silicon.

## Database settings

Environment variables read by the server (defaults match `docker-compose.yml`):

| Variable | Default |
|---|---|
| `TURNSYNC_DB_HOST` / `TURNSYNC_DB_PORT` | `localhost` / `1433` |
| `TURNSYNC_DB_USER` / `TURNSYNC_DB_PASSWORD` | `sa` / `TurnSync_Dev1!` (dev only: change it anywhere real) |
| `TURNSYNC_DB_NAME` | `turnsync` |

Schema: `server/migrations/*.sql`, applied in file-name order by `server/sql.ts` (new files are picked up automatically). Add a file for each change; never edit an applied one.

## Using it

Full user guide (roles and what each does, in Vietnamese): [docs/HUONG_DAN_SU_DUNG.md](docs/HUONG_DAN_SU_DUNG.md).

The first screen is the sign-in page with two buttons. The first time, **Admin** shows "Create the first admin" (there is no default account). The admin then opens **Accounts** to add airport staff (each staff account has one role: Ramp, Turnaround Control, Load Control, Captain EFB or OCC) and to disable or re-enable accounts. The admin also gets an **Audit trail** (logins, failed logins, every write) and a **System** overview. Staff sign in with **Airport staff** and see only their role's screen; a captain signs loadsheets as their own account. Five wrong passwords lock an account for a minute; a disabled account is signed out within a second (10 seconds on the Ramp screen).

The sun/moon icon switches light and dark mode. OCC → "Reset demo data" reloads the sample flights; `sample-schedule.csv` shows the import format.

## Logo and app icon

`public/logo.svg` (mark + name) and `public/logo-mark.svg` (mark only) are the sources; `assets/app-icon.png` is the 1024 px render the app icons in `src-tauri/icons` were generated from (`pnpm tauri icon assets/app-icon.png`).
