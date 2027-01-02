import type { Metadata } from "next";
import { getLocale, getTranslations } from "next-intl/server";
import { pageMetadata } from "@/lib/seo";
import Navbar from "@/components/layout/Navbar";
import Footer from "@/components/layout/Footer";
import PageHero, { type PageHeroProps } from "@/components/sections/PageHero";
import Breadcrumbs from "@/components/layout/Breadcrumbs";
import { sanitizeHtml } from "@/lib/sanitize-html";
import { demoteH1 } from "@/lib/headings";

const API = process.env.NEXT_PUBLIC_API_URL || "http://localhost:4000/api/v1";

type CmsPage = PageHeroProps & { title: string; content: string; meta_description: string; hero_enabled: boolean };

async function getCmsPage(locale: string): Promise<CmsPage | null> {
  try {
    const res = await fetch(`${API}/pages/public/terms?lang=${locale}`, { cache: "no-store" });
    if (!res.ok) return null;
    const json = await res.json();
    return (json.data ?? json) as CmsPage;
  } catch {
    return null;
  }
}

const SECTIONS = [
  { title: "Acceptance of Terms", content: "By applying for or enrolling in a PAII certification program, you agree to be bound by these Terms of Service. If you do not agree, do not proceed with enrollment." },
  { title: "Enrollment & Access", content: "Upon approval of your application and receipt of payment, you receive personal, non-transferable access to the course materials for the enrolled certification. Access is for individual use only and may not be shared." },
  { title: "Refund Policy", content: "All purchases are final. Because enrollment gives you immediate access to the prep courses and learning materials, not only the certification exam, fees are non-refundable once a purchase is complete. The one exception: if PAII rejects your application, you receive an automatic full refund within 5–7 business days." },
  { title: "Exam Integrity", content: "You agree to complete all assessments independently without assistance from others. Any breach of exam integrity, including sharing questions, using unauthorized materials, or impersonating another individual, will result in immediate revocation of your credential and permanent disqualification from PAII programs." },
  { title: "Credential Use", content: "PAII credentials are issued to the individual who completed the program. You may represent your credential accurately on professional profiles and resumes. Misrepresentation of PAII credentials (claiming credentials you have not earned) is prohibited and may result in legal action." },
  { title: "Intellectual Property", content: "All course materials, videos, quizzes, and content are the intellectual property of the Professional Artificial Intelligence Institute. You may not reproduce, distribute, or create derivative works from our content without written permission." },
  { title: "Contact", content: "For questions about these terms, contact legal@paii.ca." },
];

export async function generateMetadata(): Promise<Metadata> {
  const locale = await getLocale();
  const cms = await getCmsPage(locale);
  return pageMetadata({
    title: cms?.title ?? "Terms of Service",
    description: cms?.meta_description ?? "Professional Artificial Intelligence Institute Terms of Service.",
    path: "/terms",
    locale,
  });
}

export default async function TermsPage() {
  const locale = await getLocale();
  const cms = await getCmsPage(locale);
  const tc = await getTranslations("Common");
  const breadcrumb = [{ label: tc("home"), href: "/" }, { label: "Terms of Service" }];

  return (
    <>
      <Navbar />
      {cms?.hero_enabled && <PageHero {...cms} breadcrumb={breadcrumb} />}
      <main id="main-content" tabIndex={-1} className="pb-20 bg-white" style={cms?.hero_enabled ? undefined : { paddingTop: "calc(var(--header-height, 88px) + 48px)" }}>
        <div className="container-md">
          {!cms?.hero_enabled && <Breadcrumbs items={breadcrumb} variant="light" />}
          {cms?.content ? (
            <div
              className="prose prose-slate max-w-none text-sm leading-relaxed"
              dangerouslySetInnerHTML={{ __html: cms.hero_enabled ? demoteH1(sanitizeHtml(cms.content)) : sanitizeHtml(cms.content) }}
            />
          ) : (
            <>
              <h1 className="text-4xl font-display font-black text-ink-900 mb-3">Terms of Service</h1>
              <p className="text-ink-900 text-sm mb-10">Last updated: June 1, 2026</p>
              <div className="space-y-8">
                {SECTIONS.map(({ title, content }) => (
                  <div key={title}>
                    <h2 className="text-xl font-display font-bold text-ink-900 mb-3">{title}</h2>
                    <p className="text-ink-900 leading-relaxed text-sm">{content}</p>
                  </div>
                ))}
              </div>
            </>
          )}
        </div>
      </main>
      <Footer />
    </>
  );
}

