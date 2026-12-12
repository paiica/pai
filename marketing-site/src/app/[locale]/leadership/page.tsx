import type { Metadata } from "next";
import { getLocale } from "next-intl/server";
import Link from "next/link";
import Navbar from "@/components/layout/Navbar";
import Footer from "@/components/layout/Footer";
import { ArrowRight } from "lucide-react";
import PageHero, { type PageHeroProps } from "@/components/sections/PageHero";
import LeadershipProfileCard from "@/components/sections/LeadershipProfileCard";
import { initialsFor, type LeadershipMember } from "@/data/leadership";

const API = process.env.NEXT_PUBLIC_API_URL || "http://localhost:4000/api/v1";

type CmsPage = PageHeroProps & { title: string; content: string; meta_description: string; hero_enabled: boolean };

type RosterRow = {
  section: "founder" | "advisory_board" | "executive";
  is_lead: boolean;
  name: string;
  title: string;
  description: string;
  responsibilities: string[];
  image_url: string;
  linkedin_url: string;
};

async function getCmsPage(locale: string): Promise<CmsPage | null> {
  try {
    const res = await fetch(`${API}/pages/public/leadership?lang=${locale}`, { cache: "no-store" });
    if (!res.ok) return null;
    const json = await res.json();
    return (json.data ?? json) as CmsPage;
  } catch {
    return null;
  }
}

async function getRoster(locale: string): Promise<RosterRow[]> {
  try {
    const res = await fetch(`${API}/leadership/public?lang=${locale}`, { next: { revalidate: 30 } });
    if (!res.ok) return [];
    const json = await res.json();
    return json?.data ?? [];
  } catch {
    return [];
  }
}

function toMember(row: RosterRow): LeadershipMember {
  return {
    name: row.name,
    title: row.title,
    description: row.description,
    responsibilities: row.responsibilities,
    initials: initialsFor(row.name),
    imageUrl: row.image_url || undefined,
    linkedin: row.linkedin_url || undefined,
  };
}

export async function generateMetadata(): Promise<Metadata> {
  const locale = await getLocale();
  const cms = await getCmsPage(locale);
  return {
    title: cms?.title ?? "Leadership & Governance | PAII",
    description:
      cms?.meta_description ??
      "PAII's Founder & President, International Advisory Board, and Executive Leadership Team — and how our governance structure is built.",
  };
}

export default async function LeadershipPage() {
  const locale = await getLocale();
  const [cms, roster] = await Promise.all([getCmsPage(locale), getRoster(locale)]);

  const founder = roster.find((m) => m.section === "founder");
  const advisoryBoard = roster.filter((m) => m.section === "advisory_board");
  const chairman = advisoryBoard.find((m) => m.is_lead);
  const advisors = advisoryBoard.filter((m) => !m.is_lead);
  const executiveTeam = roster.filter((m) => m.section === "executive");
  const managingDirector = executiveTeam.find((m) => m.is_lead);
  const executives = executiveTeam.filter((m) => !m.is_lead);

  return (
    <>
      <Navbar />
      <main>
        {cms?.hero_enabled ? (
          <PageHero {...cms} />
        ) : (
          <section className="pb-24 bg-hero-dark relative overflow-hidden" style={{ paddingTop: "calc(var(--header-height, 88px) + 48px)" }}>
            <div className="container-lg relative text-center">
              <span className="badge-dark mb-5">Leadership &amp; Governance</span>
              <h1 className="text-4xl sm:text-5xl font-display font-black text-white mb-5">
                Leadership &amp; Governance
              </h1>
              <p className="text-lg text-white max-w-2xl mx-auto">
                PAII brings together distinguished leaders, academics, researchers and industry professionals to advance
                artificial intelligence education, professional certification, research and innovation worldwide. Our
                governance and leadership structure combines independent strategic guidance with experienced executive
                management to support PAII&apos;s international mission.
              </p>
            </div>
          </section>
        )}

        {cms?.content ? (
          <div dangerouslySetInnerHTML={{ __html: cms.content }} />
        ) : (
          <>
            {/* Founder & President — highest institutional leadership position */}
            {founder && (
              <section className="section-padding bg-white">
                <div className="container-lg">
                  <LeadershipProfileCard member={toMember(founder)} variant="spotlight" />
                </div>
              </section>
            )}

            {/* Section A: International Advisory Board */}
            {advisoryBoard.length > 0 && (
              <section className="section-padding bg-sand-100">
                <div className="container-lg">
                  <div className="text-center mb-12">
                    <span className="badge-teal mb-4">Strategic Guidance</span>
                    <h2 className="section-title mb-5">International Advisory Board</h2>
                    <p className="section-subtitle max-w-2xl mx-auto">
                      Our International Advisory Board brings together experienced professionals and thought leaders who
                      provide strategic guidance, academic insight, industry expertise and international perspectives to
                      support PAII&apos;s development and global ambitions.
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
            )}

            {/* Section B: Executive Leadership Team */}
            {executiveTeam.length > 0 && (
              <section className="section-padding bg-white">
                <div className="container-lg">
                  <div className="text-center mb-12">
                    <span className="badge-teal mb-4">Executive Management</span>
                    <h2 className="section-title mb-5">Executive Leadership Team</h2>
                    <p className="section-subtitle max-w-2xl mx-auto">
                      Our Executive Leadership Team is responsible for translating PAII&apos;s vision into action, overseeing
                      institutional operations, advancing educational excellence, developing technology and driving
                      international growth.
                    </p>
                  </div>

                  {managingDirector && (
                    <div className="max-w-3xl mx-auto mb-8">
                      <LeadershipProfileCard member={toMember(managingDirector)} variant="distinguished" />
                    </div>
                  )}

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-6 max-w-4xl mx-auto">
                    {executives.map((member) => (
                      <LeadershipProfileCard key={member.name} member={toMember(member)} variant="standard" />
                    ))}
                  </div>
                </div>
              </section>
            )}

            {/* Governance clarification — the Advisory Board is strategic, not a corporate board */}
            <section className="section-padding bg-sand-100">
              <div className="container-md text-center">
                <span className="badge-teal mb-4">Governance Structure</span>
                <h2 className="section-title mb-5">Advice Is Separate From Authority</h2>
                <p className="text-ink-900 max-w-2xl mx-auto mb-10 leading-relaxed">
                  The International Advisory Board provides strategic and professional advice — it is not a corporate
                  Board of Directors and holds no executive management authority. PAII&apos;s Founder &amp; President
                  holds the Institute&apos;s senior-most institutional leadership position, with the Managing Director
                  overseeing day-to-day executive management. See our{" "}
                  <Link href="/board-of-directors" className="text-ink-900 font-semibold underline">Board of Directors</Link> and{" "}
                  <Link href="/accreditation" className="text-ink-900 font-semibold underline">Accreditation</Link> pages for
                  how PAII&apos;s corporate governance and exam-content independence are structured.
                </p>
                <Link href="/board-of-directors" className="btn-primary !py-4 !px-8 !text-base">
                  See Our Board of Directors <ArrowRight size={16} />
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
