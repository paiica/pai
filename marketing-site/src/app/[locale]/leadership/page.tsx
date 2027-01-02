import type { Metadata } from "next";
import { pageMetadata } from "@/lib/seo";
import { getLocale, getTranslations } from "next-intl/server";
import Link from "@/components/LocaleLink";
import Navbar from "@/components/layout/Navbar";
import Footer from "@/components/layout/Footer";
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
    const res = await fetch(`${API}/pages/public/leadership?lang=${locale}`, { cache: "no-store" });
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
    title: cms?.title ?? "PAII Leadership & Governance | Professional Artificial Intelligence Institute",
    description: cms?.meta_description ??
      "Meet the leadership of the Professional Artificial Intelligence Institute (PAII), advancing AI education, professional certification, research and global innovation.",
    path: "/leadership",
    locale,
  });
}

export default async function LeadershipPage() {
  const locale = await getLocale();
  const [cms, roster] = await Promise.all([getCmsPage(locale), getRoster(locale)]);
  const tc = await getTranslations("Common");
  const breadcrumb = [{ label: tc("home"), href: "/" }, { label: "Leadership & Governance" }];

  const founder = roster.find((m) => m.section === "founder");
  const executiveTeam = roster.filter((m) => m.section === "executive");
  const managingDirector = executiveTeam.find((m) => m.is_lead);
  const executives = executiveTeam.filter((m) => !m.is_lead);
  const chairmanName = roster.find((m) => m.section === "advisory_board" && m.is_lead)?.name;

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
          <div dangerouslySetInnerHTML={{ __html: demoteH1(sanitizeHtml(cms.content)) }} />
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

            {/* Executive Leadership Team */}
            {executiveTeam.length > 0 && (
              <section className="section-padding bg-sand-100">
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
            <section className="section-padding bg-white">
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
                    <Link href="/advisory-board" className="card-base p-5 text-center hover:border-teal-500 hover:-translate-y-0.5 transition-all duration-200">
                      <div className="text-xs font-bold uppercase tracking-widest text-teal-700 mb-2">International Advisory Board</div>
                      {chairmanName && <div className="text-sm text-ink-900 font-semibold mb-1">Chairman: {chairmanName}</div>}
                      <div className="text-xs text-ink-900/70">Strategic, academic &amp; international advice — advisory only</div>
                    </Link>
                    <div className="card-base p-5 text-center">
                      <div className="text-xs font-bold uppercase tracking-widest text-teal-700 mb-2">Executive Leadership Team</div>
                      {managingDirector && <div className="text-sm text-ink-900 font-semibold mb-1">Managing Director: {managingDirector.name}</div>}
                      <div className="text-xs text-ink-900/70">Day-to-day operational &amp; organizational management</div>
                    </div>
                  </div>
                </div>

                <p className="text-center text-ink-900/70 text-sm max-w-2xl mx-auto mt-10 leading-relaxed">
                  The <Link href="/advisory-board" className="font-semibold underline">Advisory Board</Link> advises the
                  Founder &amp; President and the Institute; it is not a subordinate operational department of the
                  Managing Director, nor does the Managing Director direct its work. See our{" "}
                  <Link href="/accreditation" className="font-semibold underline">Accreditation</Link> page for how PAII&apos;s
                  exam-content independence is structured separately from both.
                </p>
              </div>
            </section>

            {/* Closing institutional statement */}
            <section className="section-padding bg-sand-100 text-center">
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
