import type { Metadata } from "next";
import { pageMetadata } from "@/lib/seo";
import { getLocale, getTranslations } from "next-intl/server";
import Link from "@/components/LocaleLink";
import Navbar from "@/components/layout/Navbar";
import Footer from "@/components/layout/Footer";
import { ArrowRight } from "lucide-react";
import PageHero, { type PageHeroProps } from "@/components/sections/PageHero";
import Breadcrumbs from "@/components/layout/Breadcrumbs";
import LeadershipProfileCard from "@/components/sections/LeadershipProfileCard";
import { getRoster, toMember } from "@/data/leadership";
import { sanitizeHtml } from "@/lib/sanitize-html";
import { demoteH1 } from "@/lib/headings";

const API = process.env.NEXT_PUBLIC_API_URL || "http://localhost:4000/api/v1";

type CmsPage = PageHeroProps & { title: string; content: string; meta_description: string; hero_enabled: boolean };

async function getCmsPage(locale: string): Promise<CmsPage | null> {
  try {
    const res = await fetch(`${API}/pages/public/advisory-board?lang=${locale}`, { cache: "no-store" });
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
    title: cms?.title ?? "International Advisory Board | PAII",
    description: cms?.meta_description ??
      "Meet the International Advisory Board of the Professional Artificial Intelligence Institute (PAII) — distinguished professionals, academics and international business leaders providing strategic guidance.",
    path: "/advisory-board",
    locale,
  });
}

export default async function AdvisoryBoardPage() {
  const locale = await getLocale();
  const [cms, roster] = await Promise.all([getCmsPage(locale), getRoster(locale)]);
  const tc = await getTranslations("Common");
  const breadcrumb = [{ label: tc("home"), href: "/" }, { label: "International Advisory Board" }];

  const advisoryBoard = roster.filter((m) => m.section === "advisory_board");
  const chairman = advisoryBoard.find((m) => m.is_lead);
  const advisors = advisoryBoard.filter((m) => !m.is_lead);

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
              <span className="badge-dark mb-5">International Advisory Board</span>
              <h1 className="text-4xl sm:text-5xl font-display font-black text-white mb-5">
                International Advisory Board
              </h1>
              <p className="text-lg text-white max-w-2xl mx-auto">
                Distinguished professionals, academics and international business leaders providing independent
                strategic guidance to support PAII&apos;s global ambitions.
              </p>
            </div>
          </section>
        )}

        {cms?.content ? (
          <div dangerouslySetInnerHTML={{ __html: demoteH1(sanitizeHtml(cms.content)) }} />
        ) : (
          <>
            <section className="section-padding bg-white">
              <div className="container-lg">
                <div className="text-center mb-12 max-w-2xl mx-auto">
                  <p className="section-subtitle">
                    PAII&apos;s International Advisory Board brings together distinguished professionals, academics,
                    researchers and international business leaders who contribute strategic insight, professional
                    expertise and global perspectives to the Institute&apos;s development. The Board provides
                    independent advice and recommendations across artificial intelligence research, professional
                    certification, academic quality, industry partnerships and international expansion.
                  </p>
                </div>

                {chairman && (
                  <div className="max-w-3xl mx-auto mb-8">
                    <LeadershipProfileCard member={toMember(chairman)} variant="distinguished" />
                  </div>
                )}

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-6 max-w-4xl mx-auto">
                  {advisors.map((member) => (
                    <LeadershipProfileCard key={member.name} member={toMember(member)} variant="standard" />
                  ))}
                </div>
              </div>
            </section>

            <section className="section-padding bg-sand-100 text-center">
              <div className="container-md">
                <p className="text-ink-900 max-w-2xl mx-auto mb-8 leading-relaxed">
                  The Advisory Board is an advisory body, not a statutory corporate Board of Directors — members provide
                  recommendations and expertise but do not hold executive authority, ownership rights, or binding
                  decision-making powers. See our{" "}
                  <Link href="/leadership" className="font-semibold underline">Leadership &amp; Governance</Link> page for
                  PAII&apos;s Founder &amp; President and Executive Leadership Team.
                </p>
                <Link href="/leadership" className="btn-primary !py-4 !px-8 !text-base">
                  See Our Leadership &amp; Governance <ArrowRight size={16} className="rtl:-scale-x-100" />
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
