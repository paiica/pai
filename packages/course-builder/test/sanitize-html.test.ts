// Guards the HTML cleaner against silently dropping lesson style sheets.
// On Dec 20, 2026 the cleaner started removing every imported lesson's
// <style> (its CSS comments mention tags like <video>, which DOMPurify
// treats as hidden markup), so flashcards, tabs, accordions and knowledge
// checks showed as raw checkboxes for learners. These tests run on the real
// style sheets: the one stored in existing lessons and the one the importer
// writes today.
//
// Run: npm test --workspace packages/course-builder (Node 22+).
import { test, mock } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join, relative, resolve } from "node:path";
import { sanitizeHtml } from "../src/sanitize-html.ts";

const here = dirname(fileURLToPath(import.meta.url));
const repo = resolve(here, "../../..");
const read = (p: string) => readFileSync(resolve(repo, p), "utf8");

const FLASHCARD = `<div class="pv-lesson"><div class="pv-flip-card">
  <input type="checkbox" id="f1" class="pv-flip-toggle">
  <label for="f1" class="pv-flip-card-inner"><div class="pv-flip-face pv-flip-front">Front</div></label>
</div></div>`;

// The style block exactly as the importer writes it today, read from its
// source so a future edit there is tested too.
function importerStyleBlock(): string {
  const src = read("lms-platform/apps/backend/src/modules/content-import/rise-html-blocks.ts");
  const m = src.match(/const LESSON_STYLE_BLOCK = `([\s\S]*?<\/style>)`;/);
  assert.ok(m, "LESSON_STYLE_BLOCK not found in rise-html-blocks.ts");
  assert.ok(!m[1].includes("${"), "LESSON_STYLE_BLOCK has interpolation; update this test");
  return m[1];
}

function keepsStyle(styleBlock: string) {
  const out = sanitizeHtml(styleBlock + "\n" + FLASHCARD);
  assert.match(out, /<style>/, "the lesson <style> was removed");
  assert.match(out, /\.pv-flip-toggle\s*\{[^}]*opacity:\s*0/, "flashcard rules are missing");
  assert.match(out, /\.pv-sort-item\.pv-sort-correct/, "sort exercise rules are missing");
  assert.match(out, /class="pv-flip-toggle"/);
}

test("keeps the style sheet stored in existing lessons (with tag names in CSS comments)", () => {
  keepsStyle(read("packages/course-builder/test-fixtures/stored-lesson-style.html"));
});

test("keeps the style sheet the importer writes today", () => {
  keepsStyle(importerStyleBlock());
});

test("the importer's CSS has no tag-like text, so it survives even without comment stripping", () => {
  const css = importerStyleBlock().replace(/^[\s\S]*?<style>/, "").replace(/<\/style>$/, "");
  assert.doesNotMatch(css, /<[/\w!]/, "the importer's CSS contains '<' followed by a letter; DOMPurify would drop it");
});

test("still removes scripts, event handlers and markup hidden in comments", () => {
  const out = sanitizeHtml(
    `<style>/* </style><img src=x onerror=alert(1)> */ .a{color:red}</style>` +
      `<script>alert(1)</script><img src="x.png" onerror="alert(2)"><a href="javascript:alert(3)">x</a>`,
  );
  assert.doesNotMatch(out, /<script/i);
  assert.doesNotMatch(out, /onerror/i);
  assert.doesNotMatch(out, /javascript:/i);
});

test("warns in the console when a style sheet is still dropped", () => {
  const warn = mock.method(console, "warn", () => {});
  try {
    // Tag-like text outside a comment is still dropped by DOMPurify.
    sanitizeHtml(`<style>.a::before{content:"<b>"}</style><p>x</p>`);
    assert.equal(warn.mock.callCount(), 1);
    sanitizeHtml(`<style>.a{color:red}</style><p>x</p>`);
    assert.equal(warn.mock.callCount(), 1, "warned for a style sheet that was kept");
  } finally {
    warn.mock.restore();
  }
});

test("every app's copy of the cleaner is identical", () => {
  const main = read("packages/course-builder/src/sanitize-html.ts");
  for (const p of [
    "lms-platform/apps/frontend/src/lib/sanitize-html.ts",
    "lms-platform/apps/paiiexams/src/lib/sanitize-html.ts",
    "marketing-site/src/lib/sanitize-html.ts",
  ]) {
    assert.equal(read(p), main, `${p} differs from packages/course-builder/src/sanitize-html.ts`);
  }
});

test("cleaning twice (as the student lesson player does) still keeps the style sheet", () => {
  const style = read("packages/course-builder/test-fixtures/stored-lesson-style.html");
  const out = sanitizeHtml(sanitizeHtml(style + "\n" + FLASHCARD));
  assert.match(out, /\.pv-flip-toggle\s*\{[^}]*opacity:\s*0/, "flashcard rules are missing after a second pass");
});

// A second cleaner with its own DOMPurify settings undid the fix above on
// Dec 27, 2026 (lms-platform/apps/frontend/src/lib/utils.ts). Every app that
// shows lesson or page HTML must go through its sanitize-html.ts copy.
test("no other file in the lesson-showing apps calls DOMPurify directly", () => {
  const roots = [
    "lms-platform/apps/frontend/src",
    "lms-platform/apps/paiiexams/src",
    "marketing-site/src",
    "admin/src",
    "professors/src",
    "packages/course-builder/src",
  ];
  const offenders: string[] = [];
  const walk = (dir: string) => {
    for (const name of readdirSync(dir)) {
      const full = join(dir, name);
      if (statSync(full).isDirectory()) {
        if (name !== "node_modules" && name !== ".next") walk(full);
      } else if (/\.(ts|tsx|js|jsx)$/.test(name) && name !== "sanitize-html.ts") {
        if (/from\s+["'](isomorphic-)?dompurify["']|require\(["'](isomorphic-)?dompurify["']\)/.test(readFileSync(full, "utf8"))) {
          offenders.push(relative(repo, full));
        }
      }
    }
  };
  for (const r of roots) walk(resolve(repo, r));
  assert.deepEqual(offenders, [], `use sanitizeHtml from sanitize-html.ts instead of DOMPurify in: ${offenders.join(", ")}`);
});
