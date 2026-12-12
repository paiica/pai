import type { Metadata } from "next";
import { getLocale } from "next-intl/server";
import Link from "next/link";
import Navbar from "@/components/layout/Navbar";
import Footer from "@/components/layout/Footer";
import { ArrowRight } from "lucide-react";
import PageHero, { type PageHeroProps } from "@/components/sections/PageHero";

const API = process.env.NEXT_PUBLIC_API_URL || "http://localhost:4000/api/v1";

type CmsPage = PageHeroProps & { title: string; content: string; meta_description: string; hero_enabled: boolean };

async function getCmsPage(locale: string): Promise<CmsPage | null> {
  try {
    const res = await fetch(`${API}/pages/public/board-of-directors?lang=${locale}`, { cache: "no-store" });
    if (!res.ok) return null;
    const json = await res.json();
    return (json.data ?? json) as CmsPage;
  } catch {
    return null;
  }
}

const DIRECTORS = [
  { name: "Somaya Chamas", title: "Founder & President, Chair", avatar: "SC", bg: "bg-teal-600" },
  { name: "Nariman Kichli", title: "Director, Corporate Secretary & Treasurer", avatar: "NK", bg: "bg-blue-500" },
  { name: "Reda El Darwish", title: "Director", avatar: "RD", bg: "bg-amber-600" },
];

const DECISION_RIGHTS = [
  { decision: "Pricing, partnerships, hiring, business strategy", owner: "Board of Directors" },
  { decision: "Exam blueprints, cut-scores, and pass/fail criteria", owner: "Certification & Standards Committee" },
  { decision: "Individual certification revocation decisions", owner: "Certification & Standards Committee" },
  { decision: "Appeals of exam results or revocation decisions", owner: "An independent reviewer not involved in the original decision" },
];

export async function generateMetadata(): Promise<Metadata> {
  const locale = await getLocale();
  const cms = await getCmsPage(locale);
  return {
    title: cms?.title ?? "Board of Directors | PAII",
    description: cms?.meta_description ?? "PAII's Board of Directors, and what the Board does and doesn't control.",
  };
}

export default async function BoardOfDirectorsPage() {
  const locale = await getLocale();
  const cms = await getCmsPage(locale);

  return (
    <>
      <Navbar />
      <main>
        {cms?.hero_enabled ? (
          <PageHero {...cms} />
        ) : (
          <section className="pb-24 bg-hero-dark relative overflow-hidden" style={{ paddingTop: "calc(var(--header-height, 88px) + 48px)" }}>
            <div className="container-lg relative text-center">
              <span className="badge-dark mb-5">Board of Directors</span>
              <h1 className="text-4xl sm:text-5xl font-display font-black text-white mb-5">
                PAII&apos;s Board of Directors
              </h1>
              <p className="text-lg text-white max-w-2xl mx-auto">
                PAII is a for-profit company governed by its Board of Directors, with a deliberate limit on what the Board controls.
              </p>
            </div>
          </section>
        )}

        {cms?.content ? (
          <div dangerouslySetInnerHTML={{ __html: cms.content }} />
        ) : (
          <>
            <section className="section-padding bg-white">
              <div className="container-lg">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-5 max-w-3xl mx-auto">
                  {DIRECTORS.map((member) => (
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
                <p className="text-center text-ink-900/70 text-xs max-w-xl mx-auto mt-6 leading-relaxed">
                  The Board appoints and oversees PAII&apos;s Chief Executive Officer (Managing Director), who manages
                  day-to-day operations but does not hold a Board seat. See our{" "}
                  <Link href="/leadership" className="font-semibold underline">Leadership &amp; Governance</Link> page for
                  PAII&apos;s Executive Leadership Team.
                </p>
              </div>
            </section>

            <section className="section-padding bg-sand-100">
              <div className="container-lg">
                <div className="text-center mb-12">
                  <span className="badge-teal mb-4">Separation of Powers</span>
                  <h2 className="section-title mb-4">What the Board Does and Doesn&apos;t Control</h2>
                  <p className="section-subtitle max-w-xl mx-auto">
                    A certification only means something if the people deciding business strategy aren&apos;t the same people
                    deciding who passes an exam.
                  </p>
                </div>
                <div className="max-w-3xl mx-auto overflow-hidden rounded-2xl border border-sand-200">
                  <table className="w-full text-sm">
                    <thead>
                      <tr className="bg-ink-900 text-white text-left">
                        <th className="py-3 px-5 font-display font-bold">Decision</th>
                        <th className="py-3 px-5 font-display font-bold">Owner</th>
                      </tr>
                    </thead>
                    <tbody>
                      {DECISION_RIGHTS.map(({ decision, owner }, i) => (
                        <tr key={decision} className={i % 2 === 0 ? "bg-white" : "bg-sand-100"}>
                          <td className="py-3 px-5 text-ink-900">{decision}</td>
                          <td className="py-3 px-5 text-ink-900 font-semibold">{owner}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                <p className="text-center text-ink-900 text-sm max-w-2xl mx-auto mt-8 leading-relaxed">
                  No commercial officer, salesperson, or revenue target may alter exam content, pass marks, or a certification
                  decision. See our{" "}
                  <Link href="/accreditation" className="font-semibold underline">Accreditation</Link> page for how exam content
                  itself gets built.
                </p>
              </div>
            </section>

            <section className="section-padding bg-white text-center">
              <div className="container-md">
                <Link href="/leadership" className="btn-primary !py-4 !px-8 !text-base">
                  Meet Our Leadership Team <ArrowRight size={16} />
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
