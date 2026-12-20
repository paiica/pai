#!/bin/sh
# Container entrypoint for the backend (see Dockerfile).
#
# When RUN_MIGRATIONS_ON_START=true, pending Prisma migrations are applied
# before the API starts. If a migration fails, the process exits, the new
# deploy fails its start-up, and Render keeps the previous version live.
#
# Leave RUN_MIGRATIONS_ON_START unset until production has been baselined
# (prisma/MIGRATIONS.md, step 2). Otherwise `migrate deploy` would try to
# re-create tables that `db push` already made, and the deploy would fail.
set -e

if [ "$RUN_MIGRATIONS_ON_START" = "true" ]; then
  echo "[start] Applying pending database migrations (prisma migrate deploy)..."
  ./node_modules/.bin/prisma migrate deploy
else
  echo "[start] RUN_MIGRATIONS_ON_START is not 'true'; skipping database migrations."
fi

exec node dist/main
