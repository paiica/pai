"use client";

import { useCallback, useEffect, useId, useMemo, useRef, useState, type ReactNode } from "react";
import { useLocale, useTranslations } from "next-intl";
import { ArrowRight, X } from "lucide-react";
import { Link } from "@/i18n/navigation";
import { CertCardItem, LEVEL_LABEL_KEYS } from "@/components/sections/CertificationsSection";
import {
  COMPARE_MAX_DESKTOP, COMPARE_MAX_MOBILE, COMPARE_PARAM, type ComparableCert,
} from "./compare-types";

// The /certifications grid plus its "pick and compare" flow:
//  - every card has a real Compare checkbox;
//  - a sticky bottom bar lists the picks (3 max on >=1024px, 2 below);
//  - the picks live in ?compare=a,b so a comparison can be shared, and a
//    link with 2+ valid picks opens straight onto the comparison table;
//  - the table is built only from the certification records, so a newly
//    published certification can be compared with no code change.
export default function CertificationsBrowser({
  certs, initialCompare,
}: { certs: ComparableCert[]; initialCompare: string[] }) {
  const t = useTranslations("CertificationsPage");
  const tl = useTranslations("Certifications");
  const locale = useLocale();

  const [picked, setPicked] = useState<string[]>(initialCompare);
  const [open, setOpen] = useState(initialCompare.length >= 2);
  const [max, setMax] = useState(COMPARE_MAX_DESKTOP);
  const [announcement, setAnnouncement] = useState("");

  const comparisonRef = useRef<HTMLElement>(null);
  const headingRef = useRef<HTMLHeadingElement>(null);
  const barRef = useRef<HTMLDivElement>(null);
  const focusPending = useRef(false);
  const limitHintId = useId();
  const needTwoId = useId();
  const headingId = useId();

  const bySlug = useMemo(() => new Map(certs.map((c) => [c.slug, c])), [certs]);
  const pickedCerts = picked.map((s) => bySlug.get(s)).filter((c): c is ComparableCert => !!c);
  const showing = open && pickedCerts.length >= 2;
  const atLimit = picked.length >= max;

  const numberFormat = useMemo(
    () => new Intl.NumberFormat(locale, { maximumFractionDigits: 2, numberingSystem: "latn" }),
    [locale],
  );
  const money = useCallback(
    (amount: number, symbol: string) => `${symbol}${numberFormat.format(amount)}`,
    [numberFormat],
  );

  // Viewport-dependent limit: three columns fit from the lg breakpoint up.
  useEffect(() => {
    const mq = window.matchMedia("(min-width: 1024px)");
    const update = () => setMax(mq.matches ? COMPARE_MAX_DESKTOP : COMPARE_MAX_MOBILE);
    update();
    mq.addEventListener("change", update);
    return () => mq.removeEventListener("change", update);
  }, []);

  // Keep ?compare= in step with the picks (no navigation, no refetch).
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    params.delete(COMPARE_PARAM);
    const rest = params.toString();
    const compare = picked.length ? `${COMPARE_PARAM}=${picked.map(encodeURIComponent).join(",")}` : "";
    const search = [rest, compare].filter(Boolean).join("&");
    const next = `${window.location.pathname}${search ? `?${search}` : ""}${window.location.hash}`;
    if (next !== `${window.location.pathname}${window.location.search}${window.location.hash}`) {
      window.history.replaceState(null, "", next);
    }
  }, [picked]);

  // A shared link opens on the comparison: bring it into view once.
  useEffect(() => {
    if (initialCompare.length >= 2) comparisonRef.current?.scrollIntoView({ block: "start" });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // After "Compare (n)", move focus to the table heading so keyboard and
  // screen-reader users land on the result.
  useEffect(() => {
    if (showing && focusPending.current) {
      focusPending.current = false;
      comparisonRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
      headingRef.current?.focus({ preventScroll: true });
    }
  }, [showing]);

  // Leave room under the page for the fixed bar so it never hides the footer.
  const barVisible = picked.length > 0;
  useEffect(() => {
    if (!barVisible || !barRef.current) return;
    const el = barRef.current;
    const apply = () => { document.body.style.paddingBottom = `${el.offsetHeight}px`; };
    apply();
    const ro = new ResizeObserver(apply);
    ro.observe(el);
    return () => { ro.disconnect(); document.body.style.paddingBottom = ""; };
  }, [barVisible]);

  const names = (list: ComparableCert[]) => list.map((c) => c.acronym || c.title).join(", ");

  function toggle(cert: ComparableCert) {
    if (picked.includes(cert.slug)) {
      const next = picked.filter((s) => s !== cert.slug);
      setPicked(next);
      if (next.length < 2) setOpen(false);
      setAnnouncement(t("announceRemoved", { name: cert.acronym || cert.title }));
    } else if (picked.length < max) {
      setPicked([...picked, cert.slug]);
      setAnnouncement(t("announceAdded", { name: cert.acronym || cert.title, count: picked.length + 1, max }));
    }
  }

  function clearAll() {
    setPicked([]);
    setOpen(false);
    setAnnouncement(t("announceCleared"));
  }

  function openComparison() {
    if (pickedCerts.length < 2) return;
    focusPending.current = true;
    setOpen(true);
    setAnnouncement(t("announceShowing", { names: names(pickedCerts) }));
  }

  function closeComparison() {
    setOpen(false);
    setAnnouncement(t("announceClosed"));
  }

  const dash = (
    <>
      <span className="text-ink-400" aria-hidden="true">—</span>
      <span className="sr-only">{t("notListed")}</span>
    </>
  );
  const lines = (items: (string | null | false)[]) => {
    const shown = items.filter(Boolean) as string[];
    if (shown.length === 0) return dash;
    return shown.map((s, i) => <span key={i} className="block">{s}</span>);
  };

  const rows: { key: string; label: string; cell: (c: ComparableCert) => ReactNode }[] = [
    {
      key: "audience",
      label: t("rowAudience"),
      cell: (c) => {
        if (c.audience.length === 0) return dash;
        const shown = c.audience.slice(0, 3);
        const more = c.audience.length - shown.length;
        return (
          <>
            <ul className="list-disc ps-4 space-y-1">
              {shown.map((a, i) => <li key={i}>{a}</li>)}
            </ul>
            {more > 0 && <p className="mt-1 text-xs text-ink-500">{t("moreCount", { count: more })}</p>}
          </>
        );
      },
    },
    {
      key: "prerequisites",
      label: t("rowPrerequisites"),
      cell: (c) => {
        const years = c.minYearsExperience ?? 0;
        const training = c.minTrainingHours ?? 0;
        if (years <= 0 && training <= 0) return <span className="font-semibold text-teal-700">{t("none")}</span>;
        return lines([
          years > 0 && t("prereqYears", { count: years }),
          training > 0 && t("prereqTraining", { count: training }),
        ]);
      },
    },
    {
      key: "courses",
      label: t("rowCourses"),
      cell: (c) => lines([
        c.modulesCount > 0 && t("modulesCount", { count: c.modulesCount }),
        c.lessonsCount > 0 && t("lessonsCount", { count: c.lessonsCount }),
      ]),
    },
    {
      key: "hours",
      label: t("rowHours"),
      cell: (c) => (c.hours > 0 ? t("hoursValue", { count: c.hours }) : dash),
    },
    {
      key: "exam",
      label: t("rowExam"),
      cell: (c) => lines([
        c.examQuestions > 0 && t("examQuestions", { count: c.examQuestions }),
        c.examMinutes > 0 && t("examMinutes", { count: c.examMinutes }),
        c.passingScore > 0 && t("examPassMark", { score: c.passingScore }),
      ]),
    },
    {
      key: "retakes",
      label: t("rowRetakes"),
      cell: (c) => lines([
        t("retakesIncluded", { count: c.retakesIncluded }),
        c.retakeFee > 0 && t("retakeFee", { price: money(c.retakeFee, c.price.symbol) }),
      ]),
    },
    {
      key: "validity",
      label: t("rowValidity"),
      cell: (c) => (c.validityYears > 0 ? t("validityYears", { count: c.validityYears }) : dash),
    },
    {
      key: "price",
      label: t("rowPrice"),
      cell: (c) => (c.price.amount > 0 ? (
        <>
          <span className="block font-display font-black text-lg text-ink-900">{money(c.price.amount, c.price.symbol)}</span>
          <span className="block text-xs font-semibold text-ink-500">
            {c.price.code}{c.price.converted ? ` · ${t("approx")}` : ""}
          </span>
        </>
      ) : <span className="font-semibold">{t("free")}</span>),
    },
  ];

  return (
    <>
      <p className="sr-only" role="status" aria-live="polite">{announcement}</p>

      {showing && (
        <section
          ref={comparisonRef}
          aria-labelledby={headingId}
          className="mb-16 rounded-2xl border border-sand-300 bg-sand-50 p-4 sm:p-6"
          style={{ scrollMarginTop: "calc(var(--header-height, 88px) + 16px)" }}
        >
          <div className="mb-5 flex flex-wrap items-start justify-between gap-3">
            <div>
              <h2
                id={headingId}
                ref={headingRef}
                tabIndex={-1}
                className="text-2xl font-display font-black text-ink-900 focus:outline-none focus-visible:ring-2 focus-visible:ring-teal-500 rounded"
              >
                {t("comparisonHeading")}
              </h2>
              <p className="mt-1 text-sm text-ink-500">{t("comparisonHint")}</p>
            </div>
            <button
              type="button"
              onClick={closeComparison}
              className="inline-flex items-center gap-1.5 rounded-lg border border-sand-300 bg-white px-3 py-2 text-sm font-semibold text-ink-700 hover:bg-sand-100 focus-visible:outline focus-visible:outline-2 focus-visible:outline-teal-500"
            >
              <X size={14} aria-hidden="true" /> {t("closeComparison")}
            </button>
          </div>

          <div className="-mx-4 overflow-x-auto px-4 sm:mx-0 sm:px-0">
            <table className={`w-full table-fixed border-collapse text-sm text-ink-700 ${pickedCerts.length > 2 ? "min-w-[640px]" : ""}`}>
              <caption className="sr-only">{t("comparisonCaption", { names: names(pickedCerts) })}</caption>
              <colgroup>
                <col className="w-24 sm:w-44" />
                {pickedCerts.map((c) => <col key={c.slug} />)}
              </colgroup>
              <thead>
                <tr>
                  <td />
                  {pickedCerts.map((c) => {
                    const levelKey = c.level ? LEVEL_LABEL_KEYS[c.level] : undefined;
                    return (
                      <th key={c.slug} scope="col" className="px-2 pb-4 align-bottom text-start sm:px-4">
                        {c.level && (
                          <span className="mb-2 inline-block rounded-full border border-ink-900/20 px-2 py-0.5 text-[11px] font-semibold text-ink-700">
                            {levelKey ? tl(levelKey) : c.level}
                          </span>
                        )}
                        <span className="block font-display text-xl font-black uppercase leading-none text-ink-900">{c.acronym}</span>
                        <span className="mt-1 block text-xs font-semibold leading-snug text-ink-500">{c.title}</span>
                        {c.status === "coming_soon" && (
                          <span className="mt-2 inline-block rounded-full bg-teal-700 px-2 py-0.5 text-[11px] font-semibold text-white">{tl("comingSoon")}</span>
                        )}
                      </th>
                    );
                  })}
                </tr>
              </thead>
              <tbody>
                {rows.map((row) => (
                  <tr key={row.key} className="border-t border-sand-200">
                    <th scope="row" className="py-3 pe-2 align-top text-start text-xs font-bold uppercase tracking-wide text-ink-900 sm:pe-4">
                      {row.label}
                    </th>
                    {pickedCerts.map((c) => (
                      <td key={c.slug} className="break-words px-2 py-3 align-top sm:px-4">{row.cell(c)}</td>
                    ))}
                  </tr>
                ))}
                <tr className="border-t border-sand-200">
                  <th scope="row" className="py-4 pe-2 text-start sm:pe-4"><span className="sr-only">{t("rowApply")}</span></th>
                  {pickedCerts.map((c) => (
                    <td key={c.slug} className="px-2 py-4 align-top sm:px-4">
                      <Link
                        href={`/certifications/${c.slug}`}
                        className="btn-primary !w-full !gap-1.5 !px-3 !py-2.5 !text-sm"
                      >
                        {c.status === "coming_soon" ? t("viewDetails") : t("apply")}
                        <span className="sr-only"> {c.acronym || c.title}</span>
                        <ArrowRight size={14} aria-hidden="true" className="rtl:rotate-180" />
                      </Link>
                    </td>
                  ))}
                </tr>
              </tbody>
            </table>
          </div>
        </section>
      )}

      <div className="mb-8 flex flex-wrap items-baseline justify-between gap-x-6 gap-y-2 border-b border-sand-200 pb-4">
        <h2 className="text-2xl font-display font-black text-ink-900">
          {t("gridHeading")} <span className="text-base font-semibold text-ink-500">({certs.length})</span>
        </h2>
        <p className="text-sm text-ink-500">{t("gridHint", { max })}</p>
      </div>

      <div className="grid grid-cols-1 gap-6 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
        {certs.map((cert, idx) => {
          const checked = picked.includes(cert.slug);
          const disabled = !checked && atLimit;
          return (
            <CertCardItem
              key={cert.slug}
              cert={cert}
              idx={idx}
              widthClassName="w-full"
              compareSlot={
                <label
                  className={`flex items-center gap-2.5 rounded-lg border px-3 py-2 text-sm font-semibold text-white has-[:focus-visible]:outline has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-white ${
                    checked ? "border-teal-300 bg-white/10" : "border-white/25"
                  } ${disabled ? "cursor-not-allowed opacity-60" : "cursor-pointer hover:bg-white/10"}`}
                >
                  <input
                    type="checkbox"
                    className="h-4 w-4 shrink-0 accent-teal-500"
                    checked={checked}
                    disabled={disabled}
                    onChange={() => toggle(cert)}
                    aria-describedby={disabled ? limitHintId : undefined}
                  />
                  <span>
                    {disabled ? t("compareLimitShort", { max }) : t("compareLabel")}
                    <span className="sr-only"> {cert.acronym || cert.title}</span>
                  </span>
                </label>
              }
            />
          );
        })}
      </div>

      {barVisible && (
        <div
          ref={barRef}
          role="region"
          aria-label={t("barLabel")}
          className="fixed inset-x-0 bottom-0 z-40 border-t border-white/10 bg-ink-900/95 backdrop-blur"
          style={{ paddingBottom: "env(safe-area-inset-bottom)" }}
        >
          <div className="container-lg flex flex-wrap items-center gap-x-4 gap-y-2 py-3">
            <p className="text-xs font-semibold text-white/70">{t("barCount", { count: picked.length, max })}</p>
            <ul className="flex flex-wrap items-center gap-2">
              {pickedCerts.map((c) => (
                <li key={c.slug} className="inline-flex items-center gap-1 rounded-full bg-white/10 py-1 pe-1 ps-3 text-sm font-bold text-white">
                  {c.acronym || c.title}
                  <button
                    type="button"
                    onClick={() => toggle(c)}
                    aria-label={t("removeFromCompare", { name: c.acronym || c.title })}
                    className="inline-flex h-7 w-7 items-center justify-center rounded-full text-white/80 hover:bg-white/20 hover:text-white focus-visible:outline focus-visible:outline-2 focus-visible:outline-white"
                  >
                    <X size={14} aria-hidden="true" />
                  </button>
                </li>
              ))}
            </ul>
            <div className="ms-auto flex items-center gap-3">
              <button
                type="button"
                onClick={clearAll}
                className="rounded px-2 py-1 text-sm font-semibold text-white/80 underline-offset-2 hover:text-white hover:underline focus-visible:outline focus-visible:outline-2 focus-visible:outline-white"
              >
                {t("clearAll")}
              </button>
              <button
                type="button"
                onClick={openComparison}
                disabled={pickedCerts.length < 2}
                aria-describedby={pickedCerts.length < 2 ? needTwoId : undefined}
                className="btn-primary !px-5 !py-2 !text-sm disabled:cursor-not-allowed disabled:opacity-50 disabled:hover:translate-y-0 disabled:hover:bg-teal-500"
              >
                {t("compareButton", { count: pickedCerts.length })}
              </button>
            </div>
            {pickedCerts.length < 2 && (
              <p id={needTwoId} className="w-full text-xs text-white/70">{t("pickOneMore")}</p>
            )}
            {atLimit && (
              <p id={limitHintId} className="w-full text-xs text-white/70">{t("limitReached", { max })}</p>
            )}
          </div>
        </div>
      )}
    </>
  );
}
