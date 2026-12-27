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

let hooksAdded = false;
function addHooks() {
  if (hooksAdded) return;
  hooksAdded = true;
  DOMPurify.addHook("afterSanitizeAttributes", (node) => {
    const el = node as Element;
    const tag = el.tagName;
    if (tag === "IFRAME") {
      const host = httpsHost(el.getAttribute("src"));
      if (!host || !IFRAME_HOSTS.some((re) => re.test(host))) el.removeAttribute("src");
    } else if (tag === "LINK") {
      const host = httpsHost(el.getAttribute("href"));
      const isStylesheet = (el.getAttribute("rel") || "").toLowerCase() === "stylesheet";
      if (!isStylesheet || !host || !STYLESHEET_HOSTS.includes(host)) el.removeAttribute("href");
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

export function sanitizeHtml(html: string | null | undefined): string {
  if (!html) return "";
  addHooks();
  const clean = DOMPurify.sanitize(stripCssComments(html), {
    FORCE_BODY: true,
    ADD_TAGS: ["iframe", "link"],
    ADD_ATTR: ["target", "allow", "allowfullscreen", "frameborder", "loading", "draggable", "referrerpolicy"],
    // Lesson HTML has no forms of its own; a form pointing elsewhere could
    // collect a student's details on another site.
    FORBID_ATTR: ["action", "formaction"],
  });
  // A dropped style sheet fails silently (the page just looks unstyled), so
  // say so in the browser console where it can be spotted.
  if (DOMPurify.removed.some((r) => "element" in r && r.element?.nodeName === "STYLE")) {
    console.warn("sanitizeHtml removed a <style> block, so its rules will not apply to this content.");
  }
  return clean;
}
