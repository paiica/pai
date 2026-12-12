import type { Metadata } from "next";
import { getLocale } from "next-intl/server";
import Link from "next/link";
import Navbar from "@/components/layout/Navbar";
import Footer from "@/components/layout/Footer";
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
    // Falls back to the title's initials when a name is blank (e.g. the
    // Founder & President, whose name is withheld from public display) —
    // otherwise the avatar would render an empty circle.
    initials: initialsFor(row.name) || initialsFor(row.title),
    imageUrl: row.image_url || undefined,
    linkedin: row.linkedin_url || undefined,
  };
}

export async function generateMetadata(): Promise<Metadata> {
  const locale = await getLocale();
  const cms = await getCmsPage(locale);
  return {
    title: cms?.title ?? "PAII Leadership & Governance | Professional Artificial Intelligence Institute",
    description:
      cms?.meta_description ??
      "Meet the leadership and International Advisory Board of the Professional Artificial Intelligence Institute (PAII), advancing AI education, professional certification, research and global innovation.",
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
                Leadership, expertise and global perspectives advancing artificial intelligence education and professional
                excellence.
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
                      PAII&apos;s International Advisory Board brings together distinguished professionals, academics,
                      researchers and international business leaders who contribute strategic insight, professional
                      expertise and global perspectives to the Institute&apos;s development. The Board provides independent
                      advice and recommendations across artificial intelligence research, professional certification,
                      academic quality, industry partnerships and international expansion.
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
                      PAII&apos;s Executive Leadership Team is responsible for translating the Institute&apos;s vision and
                      strategic priorities into operational results — overseeing institutional management, academic and
                      certification development, organizational operations, technology infrastructure and international
                      regional expansion.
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

            {/* Organizational structure visualization */}
            <section className="section-padding bg-sand-100">
              <div className="container-md">
                <div className="text-center mb-12">
                  <span className="badge-teal mb-4">Organizational Structure</span>
                  <h2 className="section-title mb-5">Advice Is Separate From Authority</h2>
                  <p className="section-subtitle max-w-2xl mx-auto">
                    The International Advisory Board provides strategic and professional advice. It is not a statutory
                    corporate Board of Directors and does not have executive management authority, ownership rights, or
                    binding decision-making powers.
                  </p>
                </div>

                <div className="flex flex-col items-center gap-3">
                  <div className="card-base px-8 py-4 text-center border-2 border-ink-900">
                    <div className="text-xs font-bold uppercase tracking-widest text-teal-700 mb-1">Founder &amp; President</div>
                    <div className="text-sm text-ink-900/70">Highest institutional leadership position</div>
                  </div>
                  <div className="w-px h-8 bg-sand-300" />
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-6 w-full max-w-2xl">
                    <div className="card-base p-5 text-center">
                      <div className="text-xs font-bold uppercase tracking-widest text-teal-700 mb-2">International Advisory Board</div>
                      <div className="text-sm text-ink-900 font-semibold mb-1">Chairman: Elias Gbeily</div>
                      <div className="text-xs text-ink-900/70">Strategic, academic &amp; international advice — advisory only</div>
                    </div>
                    <div className="card-base p-5 text-center">
                      <div className="text-xs font-bold uppercase tracking-widest text-teal-700 mb-2">Executive Leadership Team</div>
                      <div className="text-sm text-ink-900 font-semibold mb-1">Managing Director: Zahid Hussain</div>
                      <div className="text-xs text-ink-900/70">Day-to-day operational &amp; organizational management</div>
                    </div>
                  </div>
                </div>

                <p className="text-center text-ink-900/70 text-sm max-w-2xl mx-auto mt-10 leading-relaxed">
                  The Advisory Board advises the Founder &amp; President and the Institute; it is not a subordinate
                  operational department of the Managing Director, nor does the Managing Director direct its work. See our{" "}
                  <Link href="/accreditation" className="font-semibold underline">Accreditation</Link> page for how PAII&apos;s
                  exam-content independence is structured separately from both.
                </p>
              </div>
            </section>

            {/* Closing institutional statement */}
            <section className="section-padding bg-white text-center">
              <div className="container-md">
                <p className="text-ink-900 max-w-2xl mx-auto leading-relaxed">
                  PAII&apos;s leadership structure reflects an institution built for international reach: independent
                  strategic counsel from a global Advisory Board, paired with accountable executive management — both in
                  service of a single, clearly stated institutional vision.
                </p>
              </div>
            </section>
          </>
        )}
      </main>
      <Footer />
    </>
  );
}
