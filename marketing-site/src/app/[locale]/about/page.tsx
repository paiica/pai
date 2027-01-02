import type { Metadata } from "next";
import { getLocale, getTranslations } from "next-intl/server";
import { pageMetadata } from "@/lib/seo";
import Link from "@/components/LocaleLink";
import Navbar from "@/components/layout/Navbar";
import Footer from "@/components/layout/Footer";
import { Shield, Globe2, Users2, Award, CheckCircle2, ArrowRight } from "lucide-react";
import PageHero, { type PageHeroProps } from "@/components/sections/PageHero";
import Breadcrumbs from "@/components/layout/Breadcrumbs";
import { sanitizeHtml } from "@/lib/sanitize-html";
import { demoteH1 } from "@/lib/headings";

const API = process.env.NEXT_PUBLIC_API_URL || "http://localhost:4000/api/v1";

type CmsPage = PageHeroProps & { title: string; content: string; meta_description: string; hero_enabled: boolean };

async function getCmsPage(locale: string): Promise<CmsPage | null> {
  try {
    const res = await fetch(`${API}/pages/public/about?lang=${locale}`, { cache: "no-store" });
    if (!res.ok) return null;
    const json = await res.json();
    return (json.data ?? json) as CmsPage;
  } catch {
    return null;
  }
}

export async function generateMetadata(): Promise<Metadata> {
  const locale = await getLocale();
  const cms = await getCmsPage(locale);
  return pageMetadata({
    title: cms?.title ?? "About PAII",
    description: cms?.meta_description ?? "Learn about the Professional Artificial Intelligence Institute — our mission, values, advisory board, and commitment to rigorous AI certification.",
    path: "/about",
    locale,
  });
}

const BOARD = [
  { name: "Dr. Zahid Hussain", title: "Associate Professor, University of Bradford", avatar: "ZH", bg: "bg-purple-500" },
  { name: "Dr. Manal Yunis", title: "Associate Professor of Management, Lebanese American University", avatar: "MY", bg: "bg-blue-500" },
];

const VALUES = [
  { icon: Shield, title: "Credential Integrity", desc: "Our certifications mean something. Every exam question, every curriculum module, and every assessment criterion undergoes independent review. We never compromise on rigor." },
  { icon: Globe2, title: "Global Accessibility", desc: "World-class AI credentials should be accessible to professionals everywhere. We offer flexible payment, translated materials, and region-adjusted pricing." },
  { icon: Users2, title: "Community-Driven", desc: "PAII is built by practitioners, for practitioners. Our curriculum is shaped by the professionals in our community and updated quarterly." },
  { icon: Award, title: "Career Impact", desc: "Every program decision is measured against one question: does this help our learners advance their careers? If not, we don't include it." },
];

export default async function AboutPage() {
  const locale = await getLocale();
  const cms = await getCmsPage(locale);
  const tc = await getTranslations("Common");
  const t = await getTranslations("AboutPage");
  const breadcrumb = [{ label: tc("home"), href: "/" }, { label: t("badge") }];

  return (
    <>
      <Navbar />
      <main id="main-content" tabIndex={-1}>
        {/* Hero — CMS-controlled if enabled, otherwise the original hardcoded copy */}
        {cms?.hero_enabled ? (
          <PageHero {...cms} breadcrumb={breadcrumb} />
        ) : (
          <section className="pb-24 bg-hero-dark relative overflow-hidden" style={{ paddingTop: "calc(var(--header-height, 88px) + 48px)" }}>
            <div className="container-lg relative text-center">
              <Breadcrumbs items={breadcrumb} />
              <span className="badge-dark mb-5">{t("badge")}</span>
              <h1 className="text-4xl sm:text-5xl font-display font-black text-white mb-5">
                {t("heading")}
              </h1>
              <p className="text-lg text-white max-w-2xl mx-auto">
                {t("body")}
              </p>
            </div>
          </section>
        )}

        {/* Content — CMS if available, otherwise hardcoded */}
        {cms?.content ? (
          <div dangerouslySetInnerHTML={{ __html: demoteH1(sanitizeHtml(cms.content)) }} />
        ) : (
          <>
            <section id="mission" className="section-padding bg-white">
              <div className="container-md">
                <div className="grid grid-cols-1 lg:grid-cols-2 gap-14 items-start">
                  <div>
                    <span className="badge-teal mb-4">Our Mission</span>
                    <h2 className="section-title mb-5">Closing the AI Credibility Gap</h2>
                    <p className="text-ink-900 leading-relaxed mb-5">
                      In 2023, we noticed a growing problem: organizations were scrambling to implement AI,
                      professionals were scrambling to learn AI, but there was no trusted credential standard
                      to bridge the gap. LinkedIn courses and YouTube tutorials don't signal professional
                      competence to employers. MBAs don't cover AI adequately. Engineering degrees are
                      inaccessible to most professionals.
                    </p>
                    <p className="text-ink-900 leading-relaxed mb-5">
                      PAII was founded to solve that problem — to create professional certification
                      infrastructure for AI skills, playing the same credentialing role that organizations
                      like PMI and CSI play in their own professions.
                    </p>
                    <p className="text-ink-900 leading-relaxed">
                      We build programs that are rigorous enough to mean something, accessible enough for
                      working professionals, and practical enough to create immediate impact.
                    </p>
                  </div>
                  <div className="space-y-4">
                    {[
                      "Founded by AI practitioners and credential design experts",
                      "Curriculum reviewed quarterly to stay current",
                      "Independent psychometric exam development",
                      "ISO/IEC 17024-aligned credentialing framework",
                      "No sponsorship from AI vendors — 100% independent",
                      "Guided by an academic and industry advisory board",
                    ].map((item) => (
                      <div key={item} className="flex items-start gap-3 bg-sand-100 rounded-xl p-4 border border-sand-200">
                        <CheckCircle2 size={16} className="text-ink-900 flex-shrink-0 mt-0.5" />
                        <span className="text-sm text-ink-900">{item}</span>
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            </section>

            <section className="section-padding bg-sand-100">
              <div className="container-lg">
                <div className="text-center mb-12">
                  <span className="badge-teal mb-4">Our Values</span>
                  <h2 className="section-title">What We Stand For</h2>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-5">
                  {VALUES.map(({ icon: Icon, title, desc }) => (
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

            <section id="board" className="section-padding bg-white">
              <div className="container-lg">
                <div className="text-center mb-12">
                  <span className="badge-teal mb-4">Advisory Board</span>
                  <h2 className="section-title mb-4">Guided by Industry Leaders</h2>
                  <p className="section-subtitle max-w-xl mx-auto">
                    Our programs are shaped by active practitioners and thought leaders from the world's leading organizations.
                  </p>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-5 max-w-2xl mx-auto">
                  {BOARD.map((member) => (
                    <div key={member.name} className="card-base p-6 flex items-center gap-4">
                      <div className={`w-14 h-14 ${member.bg} rounded-2xl flex items-center justify-center text-white text-sm font-black flex-shrink-0`}>
                        {member.avatar}
                      </div>
                      <div>
                        <div className="font-display font-bold text-ink-900 text-sm">{member.name}</div>
                        <div className="text-xs text-ink-900 leading-snug mt-0.5">{member.title}</div>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </section>

            <section id="accreditation" className="section-padding bg-sand-100">
              <div className="container-md text-center">
                <span className="badge-teal mb-4">Accreditation</span>
                <h2 className="section-title mb-5">Standards-Aligned Credentialing</h2>
                <p className="text-ink-900 max-w-2xl mx-auto mb-10 leading-relaxed">
                  PAII is an independent certification body. We are not accredited by ISO, IEC, or the
                  National Commission for Certifying Agencies (NCCA) — our curriculum and exam blueprint
                  are designed using ISO/IEC 17024 personnel certification principles and psychometric
                  best practices.
                </p>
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

