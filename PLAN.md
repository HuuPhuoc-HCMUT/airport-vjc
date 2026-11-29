# VJ TurnSync — Tauri desktop app, built in stages

## Context
The Vietjet report (Sections 4–5) finds that turnaround delays at TSN get worse because ramp milestones sit on a paper checklist, the loadsheet is walked to the captain, and task times are radioed to office staff who re-key TOBT into A-CDM, which adds a 5–10 min lag and can lose the TSAT slot. The proposed IS is **VJ TurnSync** (FR1–FR10, Tables 5.2/5.3). We build it as a Tauri desktop app: one app with a local SQLite database and a role switch (Ramp, Load Control, Captain EFB, Turnaround Control, OCC). External systems (OCC schedule, DCS, A-CDM portal, AMOS) are simulated inside the app. UI language: English.

**The work is split into 5 stages instead of one big build.** Each stage ends with an app that runs and is tested, so a bug is caught in the stage that introduced it, and the user can demo or stop after any stage. Stages 1–4 cover FR1–FR9. Stage 5 (FR10 offline sync across devices) only makes sense once there are several devices, so it is a decision for later.

**First action of Stage 1:** copy this plan to `/Users/tgknam/dev/airport-mis/PLAN.md` and tick off stages there as they finish, so later sessions can pick up from it.

## Changes after approval (requested while building Stage 4)
- **Database is SQL Server, not SQLite.** `tauri-plugin-sql` has no SQL Server driver, so the Rust side (`src-tauri/src/db.rs`, `tiberius` with rustls: native-tls failed the TLS handshake on macOS) exposes `db_select` / `db_execute`, the SQL is T-SQL, and `docker-compose.yml` runs the server. Migrations 1–4 were folded into `src-tauri/migrations/001_initial.sql` (the SQLite demo data was discarded).
- **Sign-in page and accounts** (replace the per-role PINs of Stage 4): Admin and Airport staff buttons, username/password accounts in a `users` table (migration 002), admin page with account create/disable, audit trail and system overview. New logo and app icons.
- Light/dark toggle in the top bar, and an airport palette (signage navy and yellow, status green/amber/red).

## Stack (fixed for all stages)
- Tauri 2 + React + TypeScript + Vite (`pnpm create tauri-app . --template react-ts --manager pnpm`).
- Rust is **not installed**: install it with rustup (`curl https://sh.rustup.rs -sSf | sh -s -- -y`). This needs the user's approval. Xcode CLT, Node 22 and pnpm are already installed.
- Rust crates: `tiberius`, `tokio`, `tokio-util` (SQL Server; replaces `tauri-plugin-sql`). No UI, state or test library.
- All business rules are pure functions in `src/logic.ts`, tested with `node --test --experimental-strip-types src/logic.test.ts`.
- SQL lives in `src/db.ts` with bound parameters. Schema changes are numbered migrations in `src-tauri/src/lib.rs`, one per stage.
- Screens: `src/App.tsx` (role picker) + `src/views/<Role>.tsx`.

## Stage 1 — Foundation + FR1, FR2, FR3  ✅ DONE (tests pass, app boots, DB migrates and seeds; UI not clicked through yet)
- Set up Rust, the scaffold, the sql plugin and capabilities (`src-tauri/capabilities/default.json`), window title "VJ TurnSync", and PLAN.md.
- Migration 1: `flights` (flight_no, route, reg, ac_type, stand, sta, std, eta, on_block, off_block, DCS pax/bags) and `milestones` (flight_id, task, started_at, finished_at).
- `logic.ts`: `TASKS` = the A321 plan from Table 4.1 (offset, duration, 30-min standard); `taskState()` → pending/running/done/late; `parseScheduleCsv()` validates columns, times and duplicates (trust boundary).
- **OCC**: import the schedule CSV, edit ETA/stand. **Ramp**: pick a flight, then big On-block / Start / Finish / Off-block buttons, at most 3 taps. **Turnaround Control**: grid of active turnarounds with a bar per task, amber/red when late; refreshes every second and after each write.
- `src/seed.ts` + `sample-schedule.csv`: about 8 TSN flights today at different stages.
- Done when: the tests pass, and in `pnpm tauri dev` a tap on Ramp shows on Control at once and a task past its planned window turns red.

## Stage 2 — FR7 TOBT + A-CDM simulation, FR9 delay codes  ✅ DONE (13 tests pass, migration 2 applied, engine sends TOBT; UI not clicked through by Claude)
- Migration 2: `flights.tobt/tobt_sent_at/tsat`, `acdm_log`, `delays`.
- `predictTobt()` = max(STD, latest projected task end + door-close tail); `tobtAction()`: a change ≤5 min is sent automatically, a bigger one needs a Confirm on Control; `simulateTsat()`: the slot is kept only if the update is sent at least 5 min before the old TOBT, so the As-Is lag can be shown side by side.
- An off-block later than STD+15 asks for an IATA delay code. `delayReport()` groups minutes by code, route and the task that overran. OCC shows the A-CDM log and the delay report.
- Done when: the tests (on-time, overrun, >5-min rule, TSAT kept/lost, report totals) pass, and the demo goes ETA delay → TOBT predicted → confirmed → A-CDM log.

## Stage 3 — FR5 eLoadsheet, FR6 captain digital signature  ✅ DONE (16 tests pass, migration 3 applied, SQL void/stale-sign replayed on a DB copy; UI not clicked through by Claude; no "draft" status: Calculate is a live preview)
- Migration 3: `loadsheets` (flight_id, version, figures, ZFW/TOW, notoc, status draft/sent/signed/void, signed_by, signed_at, sig_hash) and `audit_log`.
- `calcLoadsheet()`: standard masses (adult 84, child 35, infant 10 kg), bag weight from the ramp, A321 DOW; checks MZFW/MTOW. `shortcut: no CG/trim, add before any real use`.
- **Load Control**: DCS figures + ramp bag count → calculate → send. Any change creates a new version and voids the old signature. **Captain EFB**: view the loadsheet + NOTOC, then Sign = SHA-256 (Web Crypto) of the loadsheet JSON + name + time, written to the audit log.
- Done when: the maths and limit tests pass, and changing figures after signing voids the signature and asks for a new one.

## Stage 4 — FR4 resource re-assignment, FR8 IATA messages, NFR security  ✅ DONE (22 TS + 1 Rust tests; run against SQL Server 2022 in Docker: migration, seed, engine and every db.ts statement verified; UI not clicked through, Screen Recording permission missing)
- Migration 4: `staff` (name, team from Table 4.2), `gse` (type from Table 4.3, unit id), `assignments` (flight_id, resource, from, to), `messages` (outbox).
- `findConflicts()`: a resource booked on overlapping windows after an ETA or stand change. `suggestReassign()`: a free resource of the same type. Control sees the conflicts and accepts a suggestion with one click.
- `buildMvt/Ldm/Cpm/Ucm()`: plain-text messages in simplified IATA AHM layout, created at off-block and shown in an OCC "Messages" tab. `shortcut: simplified formats, check against AHM before connecting to a real OCC`.
- Basic security: a PIN per role (hashed) instead of the free role picker, role checks before each write, and the audit log covers milestones and TOBT sends too. Real MFA and encryption at rest are out of scope for a local demo.
- Done when: the conflict and message-format tests pass, and a late inbound on Control shows a GSE clash with a fix.

## Stage 5 (decide after Stage 4) — FR10 offline + multi-device
In this one-app version the database is local, so it already works without network. Real FR10 (tablets on the apron that sync later) needs a small sync server and an outbox queue per device, which is a different architecture. Decide on it once Stages 1–4 are demoed.

## Not planned
Vietnamese UI (the user chose English), real integrations with OCC/DCS/AMOS/A-CDM, delay-prediction ML (the report puts it in 2028), and the 99.9% availability target (a server concern).

## Verification (each stage)
1. `node --test --experimental-strip-types src/logic.test.ts` passes.
2. `pnpm tauri dev`: run that stage's demo steps and check them with screenshots.
3. After Stage 4: `pnpm tauri build` produces a macOS .app, and README.md holds the full demo script (OCC delays an inbound → Control sees the risk and a GSE clash → Ramp taps → a late task turns red → TOBT confirmed → A-CDM keeps the TSAT → eLoadsheet signed → late off-block with a delay code → MVT/LDM in the outbox → delay report).

## Web port (later change)

The app is now a web app: `server/` (Node, `pg`) holds the SQL, sessions, role checks and the TOBT engine; the browser calls `/api/<name>`. Tauri is only a desktop window around the same UI. The database later moved from SQL Server to PostgreSQL (`docker-compose.yml`, `server/migrations/001_initial.sql` rewritten). References above to `src-tauri/src/db.rs`, `src/db.ts` and `src-tauri/migrations` now mean `server/sql.ts`, `server/db.ts` and `server/migrations`. UI follows the "VJ TurnSync demo prototype" PDF.
