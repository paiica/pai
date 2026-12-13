import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import Link from "next/link";
import Navbar from "@/components/layout/Navbar";
import Footer from "@/components/layout/Footer";
import PageHero from "@/components/sections/PageHero";
import { GraduationCap, ArrowRight, Building2, Users2, BookOpen, Award, CheckCircle2 } from "lucide-react";

const API = process.env.NEXT_PUBLIC_API_URL || "http://localhost:4000/api/v1";

type PublicInstitution = {
  id: string; name: string; slug: string | null; code: string;
  logo_url: string | null; description: string | null; public_course_count: number;
};

async function getInstitutions(): Promise<PublicInstitution[]> {
  try {
    const res = await fetch(`${API}/institutions/public`, { cache: "no-store" });
    if (!res.ok) return [];
    const json = await res.json();
    return Array.isArray(json.data) ? json.data : Array.isArray(json) ? json : [];
  } catch { return []; }
}

export const metadata: Metadata = {
  title: "Academic Cloud for Institutions | Professional Artificial Intelligence Institute",
  description: "Give your students free access to PAII's AI courses and certifications through Access Pass — buy a block of seats, your students redeem them under your institution's own brand.",
};

const STEPS = [
  { n: "01", title: "Apply", description: "Tell us about your institution — a few minutes, no commitment." },
  { n: "02", title: "We set up your portal", description: "Your domain, your seat pool, your first admin account — PAII staff handles onboarding." },
  { n: "03", title: "Verify your domain", description: "Students with a @youruniversity.edu email join automatically and redeem a seat." },
  { n: "04", title: "Launch", description: "Students join automatically. Your branded Academic Cloud is live." },
];

// Photos are real, CC-licensed photography (Wikimedia Commons) — not stock
// renders — chosen to favor architecture/objects/wide crowds over close-up
// portraits of identifiable strangers, since this is commercial marketing
// copy, not editorial use. Credited inline per each license's terms.
function PhotoCredit({ author, title, dark = true }: { author: string; title: string; dark?: boolean }) {
  return (
    <a
      href={`https://commons.wikimedia.org/wiki/${encodeURIComponent(title)}`}
      target="_blank"
      rel="noopener noreferrer"
      className={`absolute bottom-2 right-3 text-[10px] tracking-wide z-10 ${dark ? "text-white/50 hover:text-white/80" : "text-ink-900/30 hover:text-ink-900/60"} transition-colors`}
    >
      Photo: {author} / Wikimedia Commons
    </a>
  );
}

export default async function InstitutionsListPage() {
  const tc = await getTranslations("Common");
  const institutions = await getInstitutions();
  const breadcrumb = [{ label: tc("home"), href: "/" }, { label: "Academic Cloud" }];

  return (
    <>
      <Navbar />
      <main>
        <PageHero
          hero_badge="Academic Cloud"
          hero_headline="Universities & Colleges on PAII"
          hero_subheadline="Give your students free access to PAII's AI courses and certifications, under your own brand."
          hero_image_url="/images/institutions/hero-campus.jpg"
          hero_cta_label="Apply Now"
          hero_cta_href="/institutions/apply"
          breadcrumb={breadcrumb}
          hero_image_credit={{ author: "Anemonemma", sourceUrl: "https://commons.wikimedia.org/wiki/File:Cherry_Blossoms_at_the_Quad_2026.jpg" }}
        />

        {/* ── Access Pass: free courses under your brand ─────────────────────── */}
        <section className="section-padding bg-white">
          <div className="container-lg">
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-12 items-center">
              <div className="relative rounded-2xl overflow-hidden shadow-card-hover order-2 lg:order-1 h-80 lg:h-[26rem]">
                <img
                  src="/images/institutions/coding-lab.jpg"
                  alt="Students working together at computers in a modern coding classroom"
                  className="w-full h-full object-cover"
                  loading="lazy"
                />
                <PhotoCredit author="Bertrand Soubeyrand" title="File:Une salle de coding de l'école 1337 Khouribga.jpg" />
              </div>
              <div className="order-1 lg:order-2">
                <span className="badge mb-4">Why Partner</span>
                <h2 className="section-title mb-4">Run an AI program without building one</h2>
                <p className="section-subtitle mb-7">Everything below is already built. You bring the students — we bring the platform.</p>
                <ul className="space-y-5">
                  <li className="flex gap-3">
                    <Building2 size={20} className="text-teal-600 flex-shrink-0 mt-0.5" />
                    <div>
                      <p className="font-display font-bold text-ink-900 mb-1">Your brand, not ours</p>
                      <p className="text-sm text-ink-900/70 leading-relaxed">Your own portal, your own name on it. Students sign in through your institution's Academic Cloud, not a generic PAII page.</p>
                    </div>
                  </li>
                  <li className="flex gap-3">
                    <Users2 size={20} className="text-teal-600 flex-shrink-0 mt-0.5" />
                    <div>
                      <p className="font-display font-bold text-ink-900 mb-1">Students join themselves</p>
                      <p className="text-sm text-ink-900/70 leading-relaxed">Verify your email domain once. From then on, anyone who signs up with a @youruniversity.edu address is recognized automatically — no rosters to upload.</p>
                    </div>
                  </li>
                  <li className="flex gap-3">
                    <BookOpen size={20} className="text-teal-600 flex-shrink-0 mt-0.5" />
                    <div>
                      <p className="font-display font-bold text-ink-900 mb-1">Access Pass for your students</p>
                      <p className="text-sm text-ink-900/70 leading-relaxed">Buy a block of seats, priced by volume. Your students redeem PAII's existing courses for free — you pay, they don't.</p>
                    </div>
                  </li>
                </ul>
              </div>
            </div>
          </div>
        </section>

        {/* ── Certification Deals ──────────────────────────────────────────────── */}
        <section className="section-padding bg-sand-50 border-y border-sand-200">
          <div className="container-lg">
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-12 items-center">
              <div>
                <span className="badge mb-4">Certification Deals</span>
                <h2 className="section-title mb-4">Negotiate terms for your own graduates</h2>
                <p className="text-sm text-ink-900/70 leading-relaxed mb-5">
                  PAII staff can set up a discount — or a full exam exemption — on any PAII certification, specific to your institution.
                </p>
                <ul className="space-y-4">
                  <li className="flex gap-3">
                    <CheckCircle2 size={18} className="text-teal-600 flex-shrink-0 mt-0.5" />
                    <p className="text-sm text-ink-900/80 leading-relaxed">
                      <span className="font-semibold text-ink-900">Discount only</span> — your students check out at a reduced price, then take the real exam like everyone else.
                    </p>
                  </li>
                  <li className="flex gap-3">
                    <CheckCircle2 size={18} className="text-teal-600 flex-shrink-0 mt-0.5" />
                    <p className="text-sm text-ink-900/80 leading-relaxed">
                      <span className="font-semibold text-ink-900">Exam exempt</span> — your own admin confirms a student finished your program. PAII staff review that confirmation against the student's PAII coursework, then issue the certificate — no exam required.
                    </p>
                  </li>
                </ul>
                <p className="text-xs text-ink-900/50 mt-6">
                  You decide who's ready. PAII reviews and issues the credential.
                </p>
              </div>
              <div className="relative rounded-2xl overflow-hidden shadow-card-hover h-80 lg:h-[26rem]">
                <img
                  src="/images/institutions/library.jpg"
                  alt="Students studying in a grand university library reading room"
                  className="w-full h-full object-cover"
                  loading="lazy"
                />
                <PhotoCredit author="Guywelch2000" title="File:Suzzallo Reading Room University of Washington restoration Seattle Washington 2026.jpg" />
              </div>
            </div>
          </div>
        </section>

        {/* ── How it works ─────────────────────────────────────────────────────── */}
        <section className="section-padding bg-white">
          <div className="container-lg">
            <div className="text-center mb-14 max-w-2xl mx-auto">
              <span className="badge mb-4">How It Works</span>
              <h2 className="section-title mb-4">From application to launch</h2>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-8">
              {STEPS.map(({ n, title, description }, i) => (
                <div key={n} className="relative">
                  <div className="font-mono text-sm font-semibold text-teal-600 tracking-wide mb-3">{n}</div>
                  <h3 className="font-display font-bold text-ink-900 text-lg mb-2">{title}</h3>
                  <p className="text-sm text-ink-900/70 leading-relaxed">{description}</p>
                  {i < STEPS.length - 1 && (
                    <div className="hidden lg:block absolute top-1.5 left-full w-8 -translate-x-4 border-t border-dashed border-sand-400" />
                  )}
                </div>
              ))}
            </div>
          </div>
        </section>

        {/* ── Outcomes band ────────────────────────────────────────────────────── */}
        <section className="relative overflow-hidden">
          <div className="absolute inset-0">
            <img
              src="/images/institutions/graduation-crowd.jpg"
              alt="A large commencement ceremony crowd in caps and gowns"
              className="w-full h-full object-cover"
              loading="lazy"
            />
            <div className="absolute inset-0 bg-black/65" />
            <PhotoCredit author="Yinan Chen" title="File:Camp Randall Stadium during graduation - graduates getting into seats.jpg" />
          </div>
          <div className="container-lg relative py-20 text-center max-w-2xl mx-auto">
            <GraduationCap size={32} className="text-teal-400 mx-auto mb-5" />
            <h2 className="text-3xl sm:text-4xl font-display font-black text-white mb-4 leading-tight">
              A real PAII credential, under your program
            </h2>
            <p className="text-white/80 leading-relaxed">
              Every certificate your graduates earn is the same one PAII issues to anyone else — verifiable, globally recognized, and backed by PAII's own review. Your program gets the credit; PAII stands behind the credential.
            </p>
          </div>
        </section>

        {/* ── Institutions on PAII ─────────────────────────────────────────────── */}
        <section className="section-padding bg-white">
          <div className="container-lg">
            {institutions.length === 0 ? (
              <div className="py-16 text-center">
                <GraduationCap size={40} className="mx-auto mb-4 text-slate-300" />
                <p className="font-semibold text-slate-500">No institutions yet — be the first.</p>
              </div>
            ) : (
              <>
                <div className="text-center mb-10 max-w-2xl mx-auto">
                  <span className="badge mb-4">On PAII</span>
                  <h2 className="section-title">Universities & colleges on PAII</h2>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-6">
                  {institutions.map((inst) => (
                    <Link
                      key={inst.id}
                      href={inst.slug ? `/institutions/${inst.slug}` : "#"}
                      className="bg-white rounded-2xl border border-sand-300 shadow-card hover:shadow-card-hover hover:-translate-y-1 transition-all duration-300 flex flex-col p-6"
                    >
                      <div className="w-12 h-12 rounded-xl bg-sand-50 border border-sand-200 flex items-center justify-center mb-4 overflow-hidden">
                        {inst.logo_url ? (
                          <img src={inst.logo_url} alt="" className="w-full h-full object-contain" />
                        ) : (
                          <GraduationCap size={20} className="text-teal-600" />
                        )}
                      </div>
                      <h3 className="font-display font-black text-ink-900 text-lg leading-snug mb-2">{inst.name}</h3>
                      {inst.description && (
                        <p className="text-sm text-ink-900/70 leading-relaxed mb-5 flex-1 line-clamp-3">{inst.description}</p>
                      )}
                      <div className="mt-auto pt-4 border-t border-sand-200 flex items-center justify-end">
                        <span className="inline-flex items-center gap-1.5 text-sm font-bold text-ink-900">
                          View <ArrowRight size={14} />
                        </span>
                      </div>
                    </Link>
                  ))}
                </div>
              </>
            )}
            <p className="text-center text-sm text-ink-900/50 mt-14">
              Representing yourself rather than a whole institution?{" "}
              <Link href="/educator" className="font-semibold text-ink-900 underline underline-offset-2">
                See our Educator Partner Program
              </Link>
              {" "}instead.
            </p>
          </div>
        </section>

        {/* ── Final CTA ────────────────────────────────────────────────────────── */}
        <section className="relative overflow-hidden">
          <div className="absolute inset-0">
            <img
              src="/images/institutions/quad-cta.jpg"
              alt="Students walking a tree-lined campus pathway in spring"
              className="w-full h-full object-cover"
              loading="lazy"
            />
            <div className="absolute inset-0 bg-black/70" />
            <PhotoCredit author="Cody Logan" title="File:UW Quad in the spring 02.jpg" />
          </div>
          <div className="container-lg relative py-20 text-center max-w-2xl mx-auto">
            <span className="badge-dark mb-5">For Universities & Colleges</span>
            <h2 className="text-3xl sm:text-4xl font-display font-black text-white mb-4 leading-tight">
              Bring your institution to PAII
            </h2>
            <p className="text-white/80 mb-8">
              Give your students free access to PAII's AI courses and certifications, under your own brand — you pay for seats, they don't.
            </p>
            <Link href="/institutions/apply" className="btn-primary inline-flex items-center gap-2">
              Apply Now <ArrowRight size={16} />
            </Link>
          </div>
        </section>
      </main>
      <Footer />
    </>
  );
}
