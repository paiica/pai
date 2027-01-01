import { getLocale, getTranslations } from "next-intl/server";
import { ArrowRight } from "lucide-react";
import Link from "@/components/LocaleLink";
import CertEmblem from "@/components/CertEmblem";
import { formatNumber, type CertPath } from "./course-catalog";

// The guided route to a certification: its required courses in the order the
// admin set, then the exam.
export default async function CertPathPanel({ path }: { path: CertPath }) {
  const locale = await getLocale();
  const t = await getTranslations("Courses");
  const n = (v: number) => formatNumber(v, locale);

  const hours = path.required.reduce((s, c) => s + c.hours, 0);
  const pdus = path.required.every((c) => c.pdus > 0) ? path.required.reduce((s, c) => s + c.pdus, 0) : 0;
  const count = path.required.length;
  const facts = [
    { label: t("coursesLabel"), value: n(count) },
    hours > 0 && { label: t("hoursLabel"), value: n(hours) },
    pdus > 0 && { label: t("pdusLabel"), value: n(pdus) },
  ].filter((f): f is { label: string; value: string } => !!f);
  const examFacts = [
    path.examQuestions > 0 && t("examQuestions", { count: path.examQuestions, n: n(path.examQuestions) }),
    path.passingScore > 0 && t("passMark", { n: n(path.passingScore) }),
  ].filter(Boolean);

  return (
    <section id="path" className="section-padding bg-white scroll-mt-24" aria-labelledby="path-title">
      <div className="container-lg grid lg:grid-cols-12 gap-12 lg:gap-16 items-start">
        <div className="lg:col-span-5">
          <CertEmblem acronym={path.acronym} level={path.level} title="" className="w-24 h-24 -ms-2 mb-6" />
          <h2 id="path-title" className="section-title mb-5">{t("pathHeading", { title: path.title })}</h2>
          <p className="section-subtitle mb-8">
            {t("pathBody", { count, n: n(count), acronym: path.acronym })}
            {path.coursesIncluded && <> {t("pathIncluded", { acronym: path.acronym })}</>}
          </p>
          <dl className="flex flex-wrap gap-x-10 gap-y-5 mb-9">
            {facts.map((f) => (
              <div key={f.label} className="flex flex-col-reverse">
                <dt className="text-sm text-sand-600">{f.label}</dt>
                <dd className="text-3xl font-display font-bold text-ink-900">{f.value}</dd>
              </div>
            ))}
          </dl>
          <Link href={`/certifications/${path.slug}`} className="btn-primary">
            {t("viewCertification", { acronym: path.acronym })}
            <ArrowRight size={16} aria-hidden="true" className="rtl:-scale-x-100" />
          </Link>
          {path.price && (
            <p className="mt-4 text-sm text-sand-600">
              {t.rich("certificationPrice", { price: () => <bdi className="font-semibold text-ink-900">{path.price}</bdi> })}
            </p>
          )}
        </div>

        <ol className="lg:col-span-7 border-t border-sand-300">
          {path.required.map((c, i) => (
            <li key={c.slug} className="border-b border-sand-300">
              <Link href={`/courses/${c.slug}`} className="group flex items-center gap-5 sm:gap-7 py-6 !no-underline">
                <span aria-hidden="true" className="w-8 flex-shrink-0 text-2xl font-display font-bold text-teal-700">{n(i + 1)}</span>
                <span className="flex-1 min-w-0">
                  <span className="block font-display font-bold text-lg sm:text-xl leading-snug text-ink-900 group-hover:text-teal-700 transition-colors">{c.title}</span>
                  {c.hours > 0 && <span className="block mt-1 text-sm text-sand-600">{t("hoursCount", { count: c.hours, n: n(c.hours) })}</span>}
                </span>
                <ArrowRight size={18} aria-hidden="true" className="flex-shrink-0 text-sand-500 group-hover:text-teal-700 transition-colors rtl:-scale-x-100" />
              </Link>
            </li>
          ))}
          <li className="flex items-center gap-5 sm:gap-7 py-6 px-5 sm:px-6 mt-6 rounded-xl bg-ink-900 text-white">
            <span className="flex-1 min-w-0">
              <span className="block font-display font-bold text-lg sm:text-xl leading-snug">{t("examStep", { acronym: path.acronym })}</span>
              <span className="block mt-1 text-sm text-white/75">{[t("examFormat"), ...examFacts].join(" · ")}</span>
            </span>
          </li>
        </ol>
      </div>
    </section>
  );
}
