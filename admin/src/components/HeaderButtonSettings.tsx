"use client";

import { useEffect, useState } from "react";
import useSWR from "swr";
import toast from "react-hot-toast";
import { Loader2 } from "lucide-react";
import { useAuthStore } from "@/store/auth.store";
import { api, ApiError } from "@/lib/api";

type Language = { code: string; name: string; native_name: string; is_rtl: boolean };
type Form = { enabled: boolean; href: string; labels: Record<string, string> };

// Mirrors marketing-site/src/lib/header-button.ts — keep in sync.
const DEFAULT_HREF = "/certifications";
const DEFAULT_LABEL = "Get Certified";
// Longer text doesn't fit beside the menu on a small laptop.
const MAX_LABEL = 25;
const INTERNAL = /^\/(?![/\\])/;
const EXTERNAL = /^https?:\/\/[^\s/]/i;

const labelKey = (code: string) => (code === "en" ? "header_button_label" : `header_button_label_${code}`);

// A page address copied from the browser becomes a path, so it opens in the
// visitor's own language and in the same tab.
function normalizeHref(raw: string): string {
  const v = raw.trim();
  return v.replace(/^https?:\/\/(www\.)?paii\.ca(?=\/|$)/i, "") || (v ? "/" : "");
}

async function withAuth<T>(call: (token: string) => Promise<T>): Promise<T> {
  const { accessToken, refreshTokens } = useAuthStore.getState();
  try {
    return await call(accessToken!);
  } catch (err) {
    if (err instanceof ApiError && err.status === 401 && (await refreshTokens())) {
      return call(useAuthStore.getState().accessToken!);
    }
    throw err;
  }
}

/** The button at the end of the public site's header. `pages` fills the link suggestions. */
export default function HeaderButtonSettings({ languages, pages }: { languages: Language[]; pages: { label: string; href: string }[] }) {
  const { accessToken } = useAuthStore();
  const { data, error, mutate } = useSWR<Record<string, string>>(
    accessToken ? ["/site-settings", "header-button"] : null,
    () => withAuth((t) => api.get<any>("/site-settings", t)).then((r: any) => r.data ?? r)
  );
  const [form, setForm] = useState<Form | null>(null);
  const [hrefError, setHrefError] = useState("");
  const [saving, setSaving] = useState(false);

  // English first; it also covers the moment before the language list loads.
  const langs: Language[] = [
    { code: "en", name: "English", native_name: "English", is_rtl: false },
    ...languages.filter((l) => l.code !== "en"),
  ];

  // Fill the form once. Later refetches must not overwrite unsaved edits.
  useEffect(() => {
    if (!data) return;
    setForm((prev) => prev ?? {
      enabled: data.header_button_enabled !== "false",
      href: data.header_button_href || DEFAULT_HREF,
      labels: Object.fromEntries(
        Object.entries(data)
          .filter(([k]) => k === "header_button_label" || k.startsWith("header_button_label_"))
          .map(([k, v]) => [k.slice("header_button_label_".length) || "en", v])
      ),
    });
  }, [data]);

  async function save() {
    if (!form) return;
    const href = normalizeHref(form.href) || DEFAULT_HREF;
    if (!INTERNAL.test(href) && !EXTERNAL.test(href)) {
      setHrefError("Start with / for a page on this site, or https:// for another site.");
      return;
    }
    setHrefError("");
    setSaving(true);
    try {
      const body: Record<string, string> = { header_button_enabled: String(form.enabled), header_button_href: href };
      for (const l of langs) body[labelKey(l.code)] = (form.labels[l.code] ?? "").trim();
      await withAuth((t) => api.patch("/site-settings", body, t));
      setForm({ ...form, href });
      mutate();
      toast.success("Header button saved");
    } catch {
      toast.error("Failed to save the header button");
    } finally {
      setSaving(false);
    }
  }

  const english = form?.labels.en?.trim();

  return (
    <section className="card p-5 mb-6" aria-labelledby="header-button-title">
      <h2 id="header-button-title" className="font-bold text-navy-900">Header button</h2>
      <p className="text-slate-500 text-sm mt-1 mb-4">The dark button at the end of the menu, on computers and in the phone menu.</p>

      {error && !form ? (
        <div className="flex items-center gap-3">
          <p className="text-red-600 text-sm">Couldn't load the button's settings.</p>
          <button onClick={() => mutate()} className="btn-outline !py-1.5 !px-4 !text-xs">Retry</button>
        </div>
      ) : !form ? (
        <p className="text-sm text-slate-500">Loading…</p>
      ) : (
        <div className="space-y-4">
          <label className="flex items-center gap-2 text-sm font-semibold text-navy-900 cursor-pointer w-fit">
            <input type="checkbox" checked={form.enabled} onChange={(e) => setForm({ ...form, enabled: e.target.checked })} />
            Show the button
          </label>

          <div>
            <label htmlFor="header-button-href" className="block text-sm font-semibold text-navy-900 mb-1">Link</label>
            <input
              id="header-button-href"
              list="header-button-pages"
              className="input-base text-sm"
              value={form.href}
              onChange={(e) => { setForm({ ...form, href: e.target.value }); setHrefError(""); }}
              placeholder={DEFAULT_HREF}
              aria-invalid={!!hrefError}
              aria-describedby="header-button-href-help"
            />
            <datalist id="header-button-pages">
              {pages.map((p) => <option key={p.href} value={p.href}>{p.label}</option>)}
            </datalist>
            <p id="header-button-href-help" className={`text-xs mt-1 ${hrefError ? "text-red-600" : "text-slate-500"}`}>
              {hrefError || "Pick a page or paste an address. Links to other sites open in a new tab."}
            </p>
          </div>

          <fieldset>
            <legend className="text-sm font-semibold text-navy-900 mb-1">Text</legend>
            <div className="space-y-2">
              {langs.map((l) => (
                <div key={l.code} className="flex items-center gap-3">
                  <label htmlFor={`header-button-${l.code}`} className="text-sm text-slate-600 w-20 flex-shrink-0">{l.name}</label>
                  <input
                    id={`header-button-${l.code}`}
                    dir={l.is_rtl ? "rtl" : "ltr"}
                    className="input-base !py-2 text-sm flex-1"
                    maxLength={MAX_LABEL}
                    value={form.labels[l.code] ?? ""}
                    onChange={(e) => setForm({ ...form, labels: { ...form.labels, [l.code]: e.target.value } })}
                    placeholder={l.code === "en" ? DEFAULT_LABEL : english || "Built-in translation"}
                  />
                </div>
              ))}
            </div>
            <p className="text-xs text-slate-500 mt-1">
              {english
                ? `Up to ${MAX_LABEL} characters; small laptops may shorten it. A language left empty shows the English text.`
                : `Up to ${MAX_LABEL} characters. Left empty, the button says "${DEFAULT_LABEL}" in each visitor's language.`}
            </p>
          </fieldset>

          <div className="flex items-center gap-3">
            <button onClick={save} disabled={saving} className="btn-primary !py-2 !px-5 !text-sm disabled:opacity-60">
              {saving && <Loader2 size={14} className="animate-spin" />} {saving ? "Saving…" : "Save button"}
            </button>
            <p className="text-xs text-slate-500">Shows on the site within about a minute.</p>
          </div>
        </div>
      )}
    </section>
  );
}
