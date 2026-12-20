#!/usr/bin/env node
// Marks every migration in prisma/migrations as already applied on a database
// that was built with `prisma db push` (production, until Dec 2026), WITHOUT
// running any SQL against it. See prisma/MIGRATIONS.md.
//
// Safety:
//   1. It first checks that the database already matches schema.prisma
//      exactly (`prisma migrate diff --exit-code`). If anything differs, it
//      prints the difference and stops without writing anything.
//   2. Without --yes it only runs that check (a dry run).
//   3. With --yes it records each migration as applied in _prisma_migrations
//      via `prisma migrate resolve --applied`. No table, column or row of app
//      data is touched. Migrations already recorded are skipped.
//
// Usage (from lms-platform/apps/backend, with DATABASE_URL pointing at the DB):
//   node scripts/baseline-migrations.mjs          # check only
//   node scripts/baseline-migrations.mjs --yes    # check, then record as applied

import { spawnSync } from "node:child_process";
import { readdirSync, statSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const backendDir = join(dirname(fileURLToPath(import.meta.url)), "..");
const migrationsDir = join(backendDir, "prisma", "migrations");
const apply = process.argv.includes("--yes");

if (!process.env.DATABASE_URL) {
  console.error("DATABASE_URL is not set. Point it at the database to baseline.");
  process.exit(1);
}

function prisma(args) {
  const res = spawnSync("npx", ["prisma", ...args], {
    cwd: backendDir,
    env: process.env,
    encoding: "utf8",
  });
  return { code: res.status, out: `${res.stdout ?? ""}${res.stderr ?? ""}` };
}

console.log("Step 1: checking that the database already matches prisma/schema.prisma ...");
const diff = prisma([
  "migrate", "diff",
  "--from-url", process.env.DATABASE_URL,
  "--to-schema-datamodel", "prisma/schema.prisma",
  "--script",
  "--exit-code",
]);
if (diff.code === 2) {
  console.error("\nThe database does NOT match schema.prisma. Nothing was changed.");
  console.error("This SQL is what it would take to make it match. Review it before doing anything else:\n");
  console.error(diff.out);
  process.exit(2);
}
if (diff.code !== 0) {
  console.error("\nCould not compare the database with the schema. Nothing was changed.\n");
  console.error(diff.out);
  process.exit(1);
}
console.log("The database matches the schema exactly.");

const migrations = readdirSync(migrationsDir)
  .filter((name) => statSync(join(migrationsDir, name)).isDirectory())
  .sort();

if (!apply) {
  console.log(`\nDry run. With --yes, these ${migrations.length} migrations would be recorded as applied (no SQL is run):`);
  for (const m of migrations) console.log(`  ${m}`);
  process.exit(0);
}

console.log(`\nStep 2: recording ${migrations.length} migrations as applied (no SQL is run) ...`);
for (const m of migrations) {
  const res = prisma(["migrate", "resolve", "--applied", m]);
  if (res.code === 0) {
    console.log(`  recorded  ${m}`);
  } else if (/P3008/.test(res.out)) {
    console.log(`  skipped   ${m} (already recorded)`);
  } else {
    console.error(`\nFailed on ${m}. Stopping here; migrations before it are recorded.\n`);
    console.error(res.out);
    process.exit(1);
  }
}

console.log("\nStep 3: final status");
const status = prisma(["migrate", "status"]);
console.log(status.out);
process.exit(status.code ?? 0);
