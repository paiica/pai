import type { Metadata } from "next";
import { getLocale, getTranslations } from "next-intl/server";
import Link from "next/link";
import Navbar from "@/components/layout/Navbar";
import Footer from "@/components/layout/Footer";
import { GraduationCap, ChevronRight, ArrowRight, BookOpen, Building2, Users2, Award } from "lucide-react";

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

const BENEFITS = [
  {
    icon: Building2,
    title: "Your brand, not ours",
    description: "Your own portal, your own name on it. Students sign in through your institution's Academic Cloud, not a generic PAII page.",
  },
  {
    icon: Users2,
    title: "Students join themselves",
    description: "Verify your email domain once. From then on, anyone who signs up with a @youruniversity.edu address is recognized automatically — no rosters to upload.",
  },
  {
    icon: BookOpen,
    title: "Access Pass for your students",
    description: "Buy a block of seats, priced by volume. Your students redeem PAII's existing courses and certifications for free — you pay, they don't.",
  },
  {
    icon: Award,
    title: "Certification partnerships",
    description: "Negotiate a discount — or a full exam exemption — on PAII certifications for students who complete your program. You decide who's ready; PAII issues the credential.",
  },
];

const STEPS = [
  { n: "01", title: "Apply", description: "Tell us about your institution — a few minutes, no commitment." },
  { n: "02", title: "We set up your portal", description: "Your domain, your seat pool, your first admin account — PAII staff handles onboarding." },
  { n: "03", title: "Verify your domain", description: "Students with a @youruniversity.edu email join automatically and redeem a seat." },
  { n: "04", title: "Launch", description: "Students join automatically. Your branded Academic Cloud is live." },
];

export default async function InstitutionsListPage() {
  const locale = await getLocale();
  const tc = await getTranslations("Common");
  const institutions = await getInstitutions();

  return (
    <>
      <Navbar />
      <main>
        <section className="pb-20 bg-hero-dark relative overflow-hidden" style={{ paddingTop: "calc(var(--header-height, 88px) + 48px)" }}>
          <div
            className="absolute inset-0 opacity-[0.05]"
            style={{
              backgroundImage: "radial-gradient(circle at 1px 1px, rgba(201,145,58,0.9) 1px, transparent 0)",
              backgroundSize: "48px 48px",
            }}
          />
          <div className="container-lg relative">
            <div className="flex items-center gap-2 text-white/60 text-xs font-semibold mb-5">
              <Link href="/" className="hover:text-white transition-colors">{tc("home")}</Link>
              <ChevronRight size={12} />
              <span className="text-white">Academic Cloud</span>
            </div>
            <span className="badge-dark mb-5">Academic Cloud</span>
            <h1 className="text-4xl sm:text-5xl font-display font-black text-white mb-5 leading-tight">
              Universities & Colleges<br /><span className="text-gradient">on PAII</span>
            </h1>
            <p className="text-lg text-white/80 max-w-2xl">
              Give your students free access to PAII's AI courses and certifications, under your own brand.
            </p>
          </div>
        </section>

        <section className="section-padding bg-white">
          <div className="container-lg">
            <div className="text-center mb-14 max-w-2xl mx-auto">
              <span className="badge mb-4">Why Partner</span>
              <h2 className="section-title mb-4">Run an AI program without building one</h2>
              <p className="section-subtitle">Everything below is already built. You bring the students — we bring the platform.</p>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-5">
              {BENEFITS.map(({ icon: Icon, title, description }) => (
                <div key={title} className="card-hover p-6">
                  <div className="w-12 h-12 rounded-2xl flex items-center justify-center mb-4 bg-sand-200 text-ink-900">
                    <Icon size={22} />
                  </div>
                  <h3 className="font-display font-bold text-ink-900 text-base mb-2">{title}</h3>
                  <p className="text-sm text-ink-900/80 leading-relaxed">{description}</p>
                </div>
              ))}
            </div>
          </div>
        </section>

        <section className="section-padding bg-sand-50 border-y border-sand-200">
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
          </div>
        </section>

        <section className="section-padding bg-sand-50 border-t border-sand-200">
          <div className="container-lg text-center max-w-2xl mx-auto">
            <span className="badge mb-5">For Universities & Colleges</span>
            <h2 className="text-3xl sm:text-4xl font-display font-black text-ink-900 mb-4 leading-tight">
              Bring your institution to PAII
            </h2>
            <p className="text-ink-900/70 mb-8">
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
