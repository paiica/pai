import DOMPurify from "isomorphic-dompurify";

// Lesson, page, blog, event and CMS HTML is written by admins and independent
// professors, and much of it was imported from outside sources. Shown raw,
// a single bad tag (an <img onerror>, a javascript: link) would run in the
// reader's browser, where login tokens sit in localStorage. Every
// dangerouslySetInnerHTML value goes through sanitizeHtml first.
//
// The rules keep what lesson content really uses (checked against the live
// database on Dec 20, 2026): styles, tables, details/summary, inputs and
// labels for the CSS-only interactive blocks, data-* attributes for the
// sorting exercise, videos, YouTube and Hugging Face embeds, and Google
// Fonts stylesheets. Scripts and event handlers are removed; they never ran
// from innerHTML anyway.
//
// isomorphic-dompurify gives the same output on the server and in the
// browser, so server-rendered pages hydrate without mismatches.

const IFRAME_HOSTS: RegExp[] = [
  /^(www\.)?youtube(-nocookie)?\.com$/,
  /^player\.vimeo\.com$/,
  /^huggingface\.co$/,
  /^([a-z0-9-]+\.)+hf\.space$/,
];
const STYLESHEET_HOSTS = ["fonts.googleapis.com"];

function httpsHost(url: string | null): string | null {
  if (!url) return null;
  try {
    const u = new URL(url);
    return u.protocol === "https:" ? u.hostname.toLowerCase() : null;
  } catch {
    return null;
  }
}

// Parts the hooks below take out themselves (DOMPurify.removed doesn't list
// them). Reset before each clean, read by findRemovedParts.
// Plain-language names for what the cleaner takes out, shown to admins and
// professors on the lesson editor (findRemovedParts below).
const REMOVED_LABELS = {
  style: "the style sheet",
  script: "scripts",
  handlers: "click and load actions on elements",
  jsLink: "javascript: links",
  formTarget: "form send-to addresses",
  embed: "videos or embeds from sites that aren't allowed",
  link: "outside style sheets other than Google Fonts",
};

let hookRemoved: string[] = [];

let hooksAdded = false;
function addHooks() {
  if (hooksAdded) return;
  hooksAdded = true;
  DOMPurify.addHook("afterSanitizeAttributes", (node) => {
    const el = node as Element;
    const tag = el.tagName;
    if (tag === "IFRAME") {
      const src = el.getAttribute("src");
      const host = httpsHost(src);
      if (!host || !IFRAME_HOSTS.some((re) => re.test(host))) {
        el.removeAttribute("src");
        if (src) hookRemoved.push(REMOVED_LABELS.embed);
      }
    } else if (tag === "LINK") {
      const href = el.getAttribute("href");
      const host = httpsHost(href);
      const isStylesheet = (el.getAttribute("rel") || "").toLowerCase() === "stylesheet";
      if (!isStylesheet || !host || !STYLESHEET_HOSTS.includes(host)) {
        el.removeAttribute("href");
        // Only a real style sheet changes how the lesson looks; preload and
        // preconnect hints don't.
        if (href && isStylesheet) hookRemoved.push(REMOVED_LABELS.link);
      }
    } else if (tag === "A" && el.getAttribute("target") === "_blank") {
      el.setAttribute("rel", "noopener noreferrer");
    }
  });
}

// DOMPurify removes any element whose text contains "<" followed by a letter
// (its guard against markup smuggled inside text). Lesson style sheets from
// the content importer carry CSS comments that mention tags such as <video>
// and <details>, so the whole <style> was being thrown away and every
// flashcard, tab, accordion and knowledge check lost its styling. Comments
// do nothing in CSS, so they are removed before cleaning. DOMPurify still
// checks the result, so this cannot let anything unsafe through.
function stripCssComments(html: string): string {
  return html.replace(/(<style\b[^>]*>)([\s\S]*?)(<\/style\s*>)/gi, (_m, open: string, css: string, close: string) =>
    open + css.replace(/\/\*[\s\S]*?\*\//g, "") + close,
  );
}

const CONFIG = {
  FORCE_BODY: true,
  ADD_TAGS: ["iframe", "link"],
  ADD_ATTR: ["target", "allow", "allowfullscreen", "frameborder", "loading", "draggable", "referrerpolicy"],
  // Lesson HTML has no forms of its own; a form pointing elsewhere could
  // collect a student's details on another site.
  FORBID_ATTR: ["action", "formaction"],
};

function clean(html: string): string {
  addHooks();
  hookRemoved = [];
  return DOMPurify.sanitize(stripCssComments(html), CONFIG) as string;
}

export function sanitizeHtml(html: string | null | undefined): string {
  if (!html) return "";
  const out = clean(html);
  // A dropped style sheet fails silently (the page just looks unstyled), so
  // say so in the browser console where it can be spotted.
  if (DOMPurify.removed.some((r) => "element" in r && r.element?.nodeName === "STYLE")) {
    console.warn("sanitizeHtml removed a <style> block, so its rules will not apply to this content.");
  }
  return out;
}

// For content shown under a page title: its own top heading becomes a second
// level one, so the page has a single main heading.
export function demoteH1(html: string): string {
  return html.replace(/<(\/?)h1(?=[\s>])/gi, "<$1h2");
}

// Elements whose loss changes nothing a learner sees or does: page metadata
// from lessons pasted as whole documents, and the <remove> wrapper that
// FORCE_BODY adds and takes away again. Comments and text (names starting
// with "#") are skipped too.
const QUIET_ELEMENTS = new Set(["REMOVE", "META", "TITLE", "BASE", "HEAD", "HTML", "BODY", "NOSCRIPT"]);

// What sanitizeHtml would take out of this HTML before a learner sees it, in
// plain words (for example ["the style sheet"]). Empty when nothing that
// matters is removed. The lesson editors show these to admins and
// professors, so a lesson never looks right in the editor and broken for
// learners without anyone being told. Uses the very same cleaning as
// sanitizeHtml, so the two can't disagree.
const IMPORTER_SCRIPTS = ['document.addEventListener("selectionchange"', "closest('[data-sort-exercise]')"];

export function findRemovedParts(html: string | null | undefined): string[] {
  if (!html || !html.trim()) return [];
  clean(html);
  const found = new Set<string>(hookRemoved);
  for (const r of DOMPurify.removed) {
    if ("element" in r && r.element) {
      const name = r.element.nodeName.toUpperCase();
      if (name.startsWith("#") || QUIET_ELEMENTS.has(name)) continue;
      if (name === "STYLE") found.add(REMOVED_LABELS.style);
      else if (name === "SCRIPT") {
        // The importer adds two scripts to every lesson (the ask-about-a-
        // selection helper and the sort exercise). The portal provides both
        // itself, so learners lose nothing when they're removed.
        const code = r.element.textContent || "";
        if (!IMPORTER_SCRIPTS.some((marker) => code.includes(marker))) found.add(REMOVED_LABELS.script);
      }
      else found.add(`<${name.toLowerCase()}> elements`);
    } else if ("attribute" in r && r.attribute) {
      const attr = r.attribute.name.toLowerCase();
      const value = (r.attribute.value || "").trim().toLowerCase();
      // An onload on a <link> is the importer's font preload trick; the plain
      // Google Fonts link next to it loads the fonts anyway.
      if (attr.startsWith("on")) {
        if (r.from?.nodeName !== "LINK") found.add(REMOVED_LABELS.handlers);
      }
      else if (attr === "action" || attr === "formaction") found.add(REMOVED_LABELS.formTarget);
      else if (value.startsWith("javascript:")) found.add(REMOVED_LABELS.jsLink);
    }
  }
  return [...found];
}
