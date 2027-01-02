import type { Metadata } from "next";
import { pageMetadata } from "@/lib/seo";
import { getLocale, getTranslations } from "next-intl/server";
import Link from "@/components/LocaleLink";
import Navbar from "@/components/layout/Navbar";
import Footer from "@/components/layout/Footer";
import { ShieldCheck, ClipboardList, Gauge, RefreshCw, ArrowRight, CheckCircle2 } from "lucide-react";
import PageHero, { type PageHeroProps } from "@/components/sections/PageHero";
import Breadcrumbs from "@/components/layout/Breadcrumbs";
import { sanitizeHtml } from "@/lib/sanitize-html";
import { demoteH1 } from "@/lib/headings";

const API = process.env.NEXT_PUBLIC_API_URL || "http://localhost:4000/api/v1";

type CmsPage = PageHeroProps & { title: string; content: string; meta_description: string; hero_enabled: boolean };

async function getCmsPage(locale: string): Promise<CmsPage | null> {
  try {
    const res = await fetch(`${API}/pages/public/accreditation?lang=${locale}`, { cache: "no-store" });
    if (!res.ok) return null;
    const json = await res.json();
    return (json.data ?? json) as CmsPage;
  } catch {
    return null;
  }
}

const EXAM_FACTS = [
  { icon: ClipboardList, title: "75–100 questions", desc: "Multiple-choice, online proctored, with a 70% passing score" },
  { icon: ShieldCheck, title: "Identity-verified", desc: "Government ID check and proctored session before every attempt" },
  { icon: RefreshCw, title: "One paid retake", desc: "No free retakes; the fee is shown on each certification's page" },
  { icon: Gauge, title: "2–3 year validity", desc: "Renew via CPE units or a short delta exam — credentials expire by design" },
];

const BUILD_STEPS = [
  { step: "1", title: "Job Task Analysis", desc: "A blueprint defines exactly which skills and knowledge domains each certification exam covers, before a single question is written." },
  { step: "2", title: "Expert Item Writing", desc: "Subject-matter experts write and cross-review every exam item against that blueprint." },
  { step: "3", title: "Independent Psychometric Review", desc: "Item difficulty, discrimination, and fairness are checked before an exam goes live, and on an ongoing basis after launch." },
];

export async function generateMetadata(): Promise<Metadata> {
  const locale = await getLocale();
  const cms = await getCmsPage(locale);
  return pageMetadata({
    title: cms?.title ?? "Accreditation | PAII",
    description: cms?.meta_description ?? "What PAII certifications are built on, what they're aligned with, and what we don't claim to be accredited by.",
    path: "/accreditation",
    locale,
  });
}

export default async function AccreditationPage() {
  const locale = await getLocale();
  const cms = await getCmsPage(locale);
  const tc = await getTranslations("Common");
  const breadcrumb = [{ label: tc("home"), href: "/" }, { label: "Accreditation" }];

  return (
    <>
      <Navbar />
      <main id="main-content" tabIndex={-1}>
        {cms?.hero_enabled ? (
          <PageHero {...cms} breadcrumb={breadcrumb} />
        ) : (
          <section className="pb-24 bg-hero-dark relative overflow-hidden" style={{ paddingTop: "calc(var(--header-height, 88px) + 48px)" }}>
            <div className="container-lg relative text-center">
              <Breadcrumbs items={breadcrumb} />
              <span className="badge-dark mb-5">Accreditation</span>
              <h1 className="text-4xl sm:text-5xl font-display font-black text-white mb-5">
                Standards-Aligned, Not Self-Proclaimed
              </h1>
              <p className="text-lg text-white max-w-2xl mx-auto">
                What a PAII certification is built on — and a plain answer to what we are and aren't accredited by.
              </p>
            </div>
          </section>
        )}

        {cms?.content ? (
          <div dangerouslySetInnerHTML={{ __html: demoteH1(sanitizeHtml(cms.content)) }} />
        ) : (
          <>
            <section className="section-padding bg-white">
              <div className="container-md">
                <span className="badge-teal mb-4">The Honest Answer</span>
                <h2 className="section-title mb-5">What We Are, and Aren't, Accredited By</h2>
                <p className="text-ink-900 leading-relaxed mb-4">
                  PAII is an independent certification body. We are <strong>not</strong> accredited by ISO, IEC, the Standards
                  Council of Canada (SCC), ANSI, or the National Commission for Certifying Agencies (NCCA) — and we don&apos;t
                  claim to be.
                </p>
                <p className="text-ink-900 leading-relaxed">
                  Our certification schemes, job task analyses, and exam blueprints are developed and maintained in rigorous
                  alignment with <strong>ISO/IEC 17024 personnel certification principles and psychometric standard-setting
                  methodologies</strong> — the same reference points used by established professional credentialing bodies.
                  Formal third-party accreditation is a multi-year goal we&apos;re building toward, not a status we claim today.
                </p>
              </div>
            </section>

            <section className="section-padding bg-sand-100">
              <div className="container-lg">
                <div className="text-center mb-12">
                  <span className="badge-teal mb-4">How It&apos;s Built</span>
                  <h2 className="section-title">How an Exam Gets Built</h2>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-5 max-w-4xl mx-auto">
                  {BUILD_STEPS.map(({ step, title, desc }) => (
                    <div key={step} className="card-base p-6">
                      <div className="w-10 h-10 rounded-xl bg-ink-900 text-white font-display font-black flex items-center justify-center mb-4">
                        {step}
                      </div>
                      <h3 className="font-display font-bold text-ink-900 text-base mb-2">{title}</h3>
                      <p className="text-sm text-ink-900 leading-relaxed">{desc}</p>
                    </div>
                  ))}
                </div>
              </div>
            </section>

            <section className="section-padding bg-white">
              <div className="container-lg">
                <div className="text-center mb-12">
                  <span className="badge-teal mb-4">Exam Rigor at a Glance</span>
                  <h2 className="section-title">What Earning and Keeping a Credential Takes</h2>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-5">
                  {EXAM_FACTS.map(({ icon: Icon, title, desc }) => (
                    <div key={title} className="card-base p-6">
                      <div className="w-12 h-12 bg-sand-100 rounded-2xl flex items-center justify-center mb-4">
                        <Icon size={22} className="text-ink-900" />
                      </div>
                      <h3 className="font-display font-bold text-ink-900 text-base mb-2">{title}</h3>
                      <p className="text-sm text-ink-900 leading-relaxed">{desc}</p>
                    </div>
                  ))}
                </div>
              </div>
            </section>

            <section className="section-padding bg-sand-100">
              <div className="container-md">
                <span className="badge-teal mb-4">Certification Integrity</span>
                <h2 className="section-title mb-5">Exam Content Is Never a Sales Decision</h2>
                <p className="text-ink-900 leading-relaxed mb-4">
                  PAII&apos;s Certification &amp; Standards Committee — not our commercial team — holds exclusive authority over
                  exam blueprints, cut-scores, and individual certification decisions. See our{" "}
                  <Link href="/leadership" className="text-ink-900 font-semibold underline">Leadership &amp; Governance</Link> page
                  for how that separation is structured.
                </p>
                <div className="space-y-3 mt-6">
                  {[
                    "Every credential can be independently verified at paii.ca/verify — free, instant, no account required.",
                    "Certifications expire after 2–3 years and must be renewed, not held indefinitely.",
                    "Cheating or exam-content sharing results in immediate credential revocation.",
                  ].map((item) => (
                    <div key={item} className="flex items-start gap-3">
                      <CheckCircle2 size={18} className="text-ink-900 flex-shrink-0 mt-0.5" />
                      <span className="text-sm text-ink-900">{item}</span>
                    </div>
                  ))}
                </div>
              </div>
            </section>

            <section className="section-padding bg-white text-center">
              <div className="container-md">
                <Link href="/certifications" className="btn-primary !py-4 !px-8 !text-base">
                  Explore Certifications <ArrowRight size={16} className="rtl:-scale-x-100" />
                </Link>
              </div>
            </section>
          </>
        )}
      </main>
      <Footer />
    </>
  );
}
