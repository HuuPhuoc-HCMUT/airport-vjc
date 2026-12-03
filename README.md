# VJ TurnSync

Web app (React + a small Node server + **PostgreSQL**, with an optional Tauri desktop window) for the turnaround system proposed in the Vietjet report. Staged build plan: [PLAN.md](PLAN.md).

```bash
docker compose up -d      # PostgreSQL 17 on localhost:5432
pnpm install
pnpm dev                  # web app + API at http://localhost:1420; creates the `turnsync` database and applies migrations
pnpm build && pnpm start  # production: one Node process serves the web app and /api on :8080 (PORT, HOST to change)
pnpm test                 # logic + server tests (no database needed)
pnpm tauri dev            # optional desktop window around the same web app (needs Rust)
```

Needs Node 22 and Docker. The browser never talks to the database: it calls `/api/<name>` on the Node server (`server/`), which checks the session and role, runs the SQL and the TOBT engine. Sessions are bearer tokens (`Authorization` header, token kept in tab-scoped `sessionStorage`, only its SHA-256 in the `sessions` table), so the web app and the API can live on different sites.

## Database settings

Environment variables read by the server (defaults match `docker-compose.yml`):

| Variable | Default |
|---|---|
| `TURNSYNC_DB_URL` | unset. A full connection string (e.g. from Neon, Supabase or Render); when set, the variables below are ignored and the database must already exist. |
| `TURNSYNC_DB_HOST` / `TURNSYNC_DB_PORT` | `localhost` / `5432` |
| `TURNSYNC_DB_USER` / `TURNSYNC_DB_PASSWORD` | `postgres` / `TurnSync_Dev1!` (dev only: change it anywhere real) |
| `TURNSYNC_DB_NAME` | `turnsync` |

Schema: `server/migrations/*.sql`, applied in file-name order by `server/sql.ts` (new files are picked up automatically). Add a file for each change; never edit an applied one. The ERD mapping, backfill assumptions, and compatibility limitations are documented in [docs/ERD_MIGRATION.md](docs/ERD_MIGRATION.md). A sanitized operational demo snapshot and restore instructions are available in [database/README.md](database/README.md).

## Deploy (Firebase Hosting + Render + Supabase)

- **Database:** a Supabase project. Use its *Session pooler* connection string (IPv4) as `TURNSYNC_DB_URL`; migrations run on the first request.
- **API:** Render Blueprint from `render.yaml` (branch `main`). Paste `TURNSYNC_DB_URL` in the Render dashboard; `TURNSYNC_ALLOWED_ORIGINS` lists the Firebase origins. The free plan sleeps after ~15 min idle, so the first request after that takes up to a minute.
- **Web app:** `VITE_API_URL=https://<render-service>.onrender.com pnpm exec vite build && firebase deploy --only hosting` (project in `.firebaserc`).

## Using it

Full user guide (roles and what each does, in Vietnamese): [docs/HUONG_DAN_SU_DUNG.md](docs/HUONG_DAN_SU_DUNG.md).

The first screen is the sign-in page with two buttons. The first time, **Admin** shows "Create the first admin" (there is no default account). The admin then opens **Accounts** to add airport staff (each staff account has one role: Ramp, Turnaround Control, Load Control, Captain EFB or OCC) and to disable or re-enable accounts. The admin also gets an **Audit trail** (logins, failed logins, every write) and a **System** overview. Staff sign in with **Airport staff** and see only their role's screen; a captain signs loadsheets as their own account. Five wrong passwords lock an account for a minute; a disabled account is signed out within a second (10 seconds on the Ramp screen).

The sun/moon icon switches light and dark mode. OCC → "Reset demo data" reloads the sample flights; `sample-schedule.csv` shows the import format.

## Playground (for presentations)

Set `TURNSYNC_DEMO=1` (already in `render.yaml`) and the sign-in page offers **Start tour**: the server creates a throwaway guest account with its own flight (`VJ 9xxx`, lands in 5 minutes) and a card at the bottom of the screen walks the guest through all five roles in 7 steps (late inbound at OCC, confirm TOBT, on-block and service at Ramp, loadsheet at Load Control, signature at Captain EFB, off-block). The thing to tap is framed in blue. A guest can change only their own flight; the presenter, signed in with a real OCC account, sees every flight and can use **Reset demo data** (it also deletes all guests).

- Show `/?qr` on the projector. It displays `public/playground-qr.svg`, a QR code of `https://<your-server>/?play`. Generate that file once with any QR tool (for example `npx qrcode -t svg -o public/playground-qr.svg "https://<your-server>/?play"`) and redeploy; without the file the page still shows the link.
- Open the site a minute before you start: the Render free plan sleeps when idle.
- Guests are capped at 200. Demo mode skips passwords for guests only, so leave it off on a real deployment.
- Try it locally: `TURNSYNC_DEMO=1 pnpm dev`, then open `http://localhost:1420/?play`.

## Logo and app icon

`public/logo.svg` (mark + name) and `public/logo-mark.svg` (mark only) are the sources; `assets/app-icon.png` is the 1024 px render the app icons in `src-tauri/icons` were generated from (`pnpm tauri icon assets/app-icon.png`).
