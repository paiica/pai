# Database migrations

## Why this file exists

Up to July 27, 2026 every schema change had a migration file in
`prisma/migrations/`. After that, production was changed with `prisma db push`,
so 47 tables, 20 enums and a number of columns existed in the live database with
no migration behind them. A database rebuilt from the migration files was missing
about half the app, and there was no history to roll back to.

`20261215070000_catch_up_schema_drift` closes that gap. It is exactly the output
of `prisma migrate diff --from-migrations prisma/migrations --to-schema-datamodel
prisma/schema.prisma`. On a fresh database, running all migrations now produces a
schema identical to `schema.prisma` (checked with `prisma migrate diff
--exit-code`, which reports no difference).

Production already has these changes, so this migration must be **recorded as
applied** there, never run. That is what `npm run db:baseline` does.

## One-time setup for production (in this order)

Run these from `lms-platform/apps/backend` on your own computer, with the
production `DATABASE_URL` (from the Render dashboard) in your shell. None of
these steps changes any table, column or row of app data.

1. **Back up the production database** (Render dashboard → the Postgres instance
   → Backups, or `pg_dump`).

2. **Check that production matches the schema.** This is read-only:

   ```sh
   DATABASE_URL="<production url>" npm run db:baseline
   ```

   It should print "The database matches the schema exactly." and list 24
   migrations. If it prints SQL instead, production differs from
   `schema.prisma`: stop there and review that SQL before going further.

3. **Record the migrations as applied.** This only writes to Prisma's own
   `_prisma_migrations` bookkeeping table:

   ```sh
   DATABASE_URL="<production url>" npm run db:baseline -- --yes
   ```

   It ends with "Database schema is up to date!". It is safe to run twice;
   migrations already recorded are skipped.

4. **Merge the pull request.** Render deploys as usual. Database migrations are
   still not run on deploy at this point.

5. **Turn on migrations at deploy (optional, recommended).** Add the environment
   variable `RUN_MIGRATIONS_ON_START=true` to the Render service "pai". From then
   on each deploy runs `prisma migrate deploy` before the API starts. If a
   migration fails, the new version doesn't start and Render keeps the previous
   one live. Only do this after step 3; before it, `migrate deploy` would try to
   re-create existing tables and every deploy would fail.

## From now on

- Don't use `db push` against production. Make schema changes locally with
  `npm run db:migrate` (that is `prisma migrate dev`), which writes a new folder
  under `prisma/migrations/`, and commit it with the schema change.
- CI fails a pull request whose `schema.prisma` has changes that no migration
  covers.
- With `RUN_MIGRATIONS_ON_START=true`, merging is all it takes to apply new
  migrations. Without it, run `DATABASE_URL="<production url>" npm run db:deploy`
  yourself after each merge that adds one.
- `db push` is still fine for a throwaway local database.
