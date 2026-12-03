# Demo database snapshot

`demo-snapshot.sql` contains a snapshot of the local demonstration data: 160 flights, 441 milestones, 88 resources, and 748 assignments. It complements the schema and migration files in `server/migrations/`. Its timestamps are historical and do not move forward automatically.

The snapshot deliberately excludes accounts, password hashes, login sessions, audit logs, loadsheets and signatures, messages, delay reports, and A-CDM history. It is not a full backup of the original database. Use a secure backup mechanism for those records.

## Restore locally

Restore only into a **fresh database** that has all migrations applied and no flight or resource data. The snapshot uses fixed IDs and is not idempotent; importing it into an existing database can fail or mix data.

1. Follow the project README to start PostgreSQL and `pnpm dev`. Open the app once so it initializes the database, then stop the app before importing. Do not sign in as staff before importing, since that can seed flights.
2. Check that migrations `001` through `005` have been applied. For the default local Docker database:

   ```bash
   docker compose exec -T postgres psql -U postgres -d turnsync -c 'SELECT version FROM _migrations ORDER BY version;'
   ```

3. Import the snapshot (default local Docker database):

   ```bash
   docker compose exec -T postgres psql -v ON_ERROR_STOP=1 -U postgres -d turnsync < database/demo-snapshot.sql
   ```

4. Start the app again and create the first admin account if needed. Staff accounts must be created separately.

The snapshot was tested with PostgreSQL 17 after migrations `001`–`005`; the legacy-to-ERD triggers populate the corresponding turnaround records on import. To load demo data relative to the current time instead, use the app's normal seed or OCC's reset function; those create a smaller dataset.
