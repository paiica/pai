# Test environment

New features are tried against a test copy of PAII, never the live
database. Until Dec 2026, changes were checked by creating and deleting
rows in production; this guide replaces that.

## What it is

| Piece | Live | Test |
| --- | --- | --- |
| Database | Supabase project `paii` | A second Supabase project, for example `paii-test` (free plan is enough) |
| API | Render service `pai` (branch `main`) | Your own machine (`npm run dev`), or a second Render service on a `staging` branch |
| Websites | Vercel production deployments | Vercel preview deployments (one per pull request) |
| Stripe | Live keys | Stripe test-mode keys |
| Email | Resend, real addresses | Resend test domain, or leave `RESEND_API_KEY` unset so mail is only logged |

## One-time setup

1. **Create the test database.** In Supabase, create a new project. Copy its
   session pooler connection string (port 5432).
2. **Build its tables from the migrations.** In `lms-platform/apps/backend`,
   with `DATABASE_URL` set to the test connection string:
   ```bash
   npm run db:deploy
   npm run db:seed
   ```
   This applies every file in `prisma/migrations`, so the test database
   matches the code exactly. Never run `db push` against the live database
   again; add a migration instead (see `prisma/MIGRATIONS.md`).
3. **Point your local backend at it.** In `lms-platform/apps/backend/.env.local`:
   ```
   DATABASE_URL=<test connection string>
   STRIPE_SECRET_KEY=<Stripe test-mode secret key>
   STRIPE_WEBHOOK_SECRET=<from `stripe listen`>
   SETTINGS_ENCRYPTION_KEY=<any 32-byte value, not the live one>
   ```
   Admin-panel settings (Stripe, S3, AI keys) are stored per database, so the
   test database starts with none of the live secrets.
4. **Point Vercel previews at a test API, not the live one.** In each Vercel
   project, set `NEXT_PUBLIC_API_URL` for the **Preview** environment only to
   the test API's address. Today previews use the live API, so clicking
   around a preview changes live data.
5. **Optional: a hosted test API.** Create a second Render web service from
   this repo, root directory `lms-platform/apps/backend`, branch `staging`,
   with the test `DATABASE_URL` and test-mode keys. Render bills it like the
   live service.

## Day to day

- Work on a branch and open a pull request. CI type-checks, lints, tests and
  checks that migrations match `schema.prisma`; Vercel builds a preview of
  each site.
- Try the change against the test database (locally, or on the preview once
  step 4 is done).
- Merge to `main` only when it works there. Merging deploys the backend to
  Render and every site to Vercel.
- If a change needs a schema change, commit the migration with it, and apply
  it to the live database with `npm run db:deploy` after merging.

## For AI coding assistants working on this repo

- Never connect to, write to or "verify against" the live database, with
  one exception: applying migrations (approved by Hassan, 2026-12-28).
  - Only migrations from a reviewed pull request whose CI is green.
  - Check the pending list first. If anything other than that PR's
    migrations is pending or failed, stop and ask.
  - When the PR's code reads the new tables or columns, apply the migration
    before merging, then check nothing is left pending.
  - Additive changes only (new tables, columns, indexes) unless Hassan says
    otherwise. Never edit or delete existing rows. Never print secrets.
- Use the test database and Stripe test mode for any end-to-end check.
- Open a pull request instead of pushing to `main`.
