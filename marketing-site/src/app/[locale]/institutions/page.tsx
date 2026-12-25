import type { Metadata } from "next";
import { getLocale, getTranslations } from "next-intl/server";
import Link from "@/components/LocaleLink";
import Image from "next/image";
import Navbar from "@/components/layout/Navbar";
import Footer from "@/components/layout/Footer";
import PageHero from "@/components/sections/PageHero";
import {
  GraduationCap, ArrowRight, BookOpen, Award, CheckCircle2,
  Briefcase, FlaskConical, Presentation, Sparkles, Globe2, TrendingUp,
  Lightbulb, BadgeCheck, Network,
} from "lucide-react";
import { localizedAlternates, jsonLdScript } from "@/lib/seo";

const API = process.env.NEXT_PUBLIC_API_URL || "http://localhost:4000/api/v1";
const SITE_URL = process.env.NEXT_PUBLIC_SITE_URL || "https://paii.ca";
const ACADEMIA_LOGIN_URL = "https://academia.paii.ca/login";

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

export async function generateMetadata(): Promise<Metadata> {
  const locale = await getLocale();
  const title = "PAII Academic Partnerships | Artificial Intelligence Education for Universities & Colleges";
  const description = "Partner with the Professional Artificial Intelligence Institute (PAII) to bring AI curriculum integration, professional certifications, faculty development, research collaboration, and executive education to your institution.";
  return {
    title, description,
    alternates: localizedAlternates("/institutions", locale),
    openGraph: { title, description, type: "website" },
    twitter: { card: "summary_large_image", title, description },
  };
}

// Qualitative only — deliberately no invented adoption/salary/market-size
// stats. PAII doesn't have credible published figures of its own yet, and
// borrowing someone else's would misrepresent them as PAII's.
const DEMAND_CARDS = [
  { icon: Sparkles, title: "AI Skills", description: "Develop practical AI competencies for the modern workforce — not just theory, but applied skill your students can use from day one." },
  { icon: Globe2, title: "Global Relevance", description: "Connect academic learning with international professional standards, so a credential means the same thing wherever a graduate takes it." },
  { icon: TrendingUp, title: "Career Readiness", description: "Prepare graduates to apply AI responsibly and effectively across industries, alongside whatever they already study." },
];

// Curriculum Integration / Faculty Development / Research Collaboration /
// Executive Education are case-by-case partnership conversations, not
// self-service platform features — no automation exists behind them today,
// same as how Certification Deals already work (PAII staff negotiate terms
// per institution, nothing is granted automatically on application).
const PROGRAMS = [
  {
    icon: BookOpen, title: "AI Curriculum Integration",
    description: "Bring AI into your existing degree programs, diplomas, and professional development offerings.",
    services: [
      "AI curriculum integration across disciplines",
      "AI-focused course development",
      "AI learning outcomes and competency frameworks",
      "Integration into business, management, technology, and other programs",
    ],
    image: "/images/institutions/coding-lab.jpg",
    imageAlt: "Students collaborating at computers in a modern AI-focused classroom",
    imageCredit: { author: "Bertrand Soubeyrand", title: "File:Une salle de coding de l'école 1337 Khouribga.jpg" },
    negotiated: true,
  },
  {
    icon: Award, title: "Professional AI Certifications",
    description: "Introduce PAII certification pathways alongside your academic programs — fundamentals, generative AI, AI for business, marketing, finance, HR, education, governance, and advanced applications.",
    services: [
      "Discounted or exam-exempt pathways, by agreement",
      "Available certification areas depend on the applicable program",
      "Students still earn the same PAII-issued credential as anyone else",
    ],
    image: "/images/institutions/graduation-crowd.jpg",
    imageAlt: "A large commencement ceremony crowd in caps and gowns",
    imageCredit: { author: "Yinan Chen", title: "File:Camp Randall Stadium during graduation - graduates getting into seats.jpg" },
    negotiated: true,
  },
  {
    icon: Presentation, title: "AI Faculty Development",
    description: "Support faculty in developing the knowledge and practical skills to teach AI-related subjects.",
    services: [
      "Faculty AI training and train-the-trainer programs",
      "AI teaching methodologies",
      "Responsible AI and academic integrity",
      "Practical AI applications in higher education",
    ],
    image: "/images/institutions/quad-cta.jpg",
    imageAlt: "A lively, tree-lined university quad with faculty and students",
    imageCredit: { author: "Cody Logan", title: "File:UW Quad in the spring 02.jpg" },
    negotiated: true,
  },
  {
    icon: FlaskConical, title: "AI Research & Innovation Collaboration",
    description: "Participate in collaborative AI research and innovation initiatives with PAII.",
    services: [
      "Applied AI research and joint projects",
      "AI innovation workshops",
      "Academic conferences and events",
      "Research dissemination and industry collaboration",
    ],
    image: "/images/institutions/library.jpg",
    imageAlt: "Students and researchers studying in a grand university library reading room",
    imageCredit: { author: "Guywelch2000", title: "File:Suzzallo Reading Room University of Washington restoration Seattle Washington 2026.jpg" },
    negotiated: true,
  },
  {
    icon: Briefcase, title: "AI Professional Development & Executive Education",
    description: "Offer continuing education and professional AI training for executives, managers, employees, and external learners.",
    services: [
      "Executive AI education and corporate training",
      "Short professional courses and AI awareness programs",
      "Customized institutional training",
    ],
    image: "/images/institutions/executive-training.jpg",
    imageAlt: "A business professional taking notes beside a laptop during a training session",
    imageCredit: { author: "Shixart1985", title: "File:Business professional engages in note-taking during a meeting at a modern office desk.jpg" },
    negotiated: true,
  },
];

const BENEFITS = [
  { icon: Lightbulb, title: "Academic Innovation", description: "Expand your academic portfolio with relevant AI education and emerging technologies, delivered by PAII." },
  { icon: BadgeCheck, title: "Professional Recognition", description: "Connect your educational offerings with PAII's professional AI certification ecosystem, subject to program eligibility." },
  { icon: TrendingUp, title: "Industry Relevance", description: "Give students practical knowledge and competencies aligned with evolving industry needs." },
  { icon: Presentation, title: "Faculty Development", description: "Strengthen faculty capabilities through AI training and educational resources." },
  { icon: Network, title: "Global Academic Network", description: "Build relationships with other academic institutions and AI professionals through PAII initiatives." },
  { icon: GraduationCap, title: "Student Career Readiness", description: "Equip graduates with practical AI knowledge that complements their academic qualifications." },
];

const PARTNERSHIP_CATEGORIES = [
  { title: "Academic Institutional Partner", description: "For universities, colleges, and accredited higher education institutions." },
  { title: "Academic Program Partner", description: "For schools, faculties, departments, and academic programs integrating PAII AI courses or certifications." },
  { title: "Academic Learning Partner", description: "For educational organizations and institutions delivering PAII-approved professional AI learning opportunities." },
];

const STEPS = [
  { n: "01", title: "Apply", description: "Tell us about your institution and what you're hoping to build together — a few minutes, no commitment." },
  { n: "02", title: "We review", description: "PAII staff review every application personally. Scope and terms are set by agreement, not automatically." },
  { n: "03", title: "We set up your access", description: "Your seat pool, Access Pass, and first admin account — PAII staff handle onboarding." },
  { n: "04", title: "Launch", description: "Your institution's PAII access is live, and students can join through it." },
];

export default async function InstitutionsListPage() {
  const locale = await getLocale();
  const tc = await getTranslations("Common");
  const institutions = await getInstitutions();
  const breadcrumb = [{ label: tc("home"), href: "/" }, { label: "Academic Partnerships" }];

  const jsonLd = {
    "@context": "https://schema.org",
    "@type": "Service",
    serviceType: "AI Academic Partnership Program",
    provider: { "@type": "EducationalOrganization", name: "Professional Artificial Intelligence Institute", url: SITE_URL },
    name: "PAII Academic Partnerships",
    description: "AI curriculum integration, professional certifications, faculty development, research collaboration, and executive education for universities and colleges.",
    areaServed: "Worldwide",
  };

  return (
    <>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: jsonLdScript(jsonLd) }} />
      <Navbar />
      <main id="main-content" tabIndex={-1}>
        <PageHero
          hero_badge="Academic Partnerships"
          hero_headline="Empowering the Next Generation of AI Professionals"
          hero_subheadline="Partner with PAII to bring world-class artificial intelligence education, professional certifications, and industry-recognized AI competencies to your institution."
          hero_image_url="/images/institutions/hero-campus.jpg"
          hero_cta_label="Become an Academic Partner"
          hero_cta_href="/institutions/apply"
          hero_secondary_cta_label="Academic Member Login"
          hero_secondary_cta_href={ACADEMIA_LOGIN_URL}
          breadcrumb={breadcrumb}
          hero_image_credit={{ author: "Anemonemma", sourceUrl: "https://commons.wikimedia.org/wiki/File:Cherry_Blossoms_at_the_Quad_2026.jpg" }}
        />

        {/* ── The growing demand for AI education ─────────────────────────────── */}
        <section className="section-padding bg-white">
          <div className="container-lg">
            <div className="text-center mb-14 max-w-2xl mx-auto">
              <span className="badge mb-4">Why This Matters</span>
              <h2 className="section-title mb-4">Prepare Your Institution for the AI Revolution</h2>
              <p className="section-subtitle">
                Artificial intelligence is reshaping business, healthcare, finance, education, engineering, and virtually every professional sector. PAII helps institutions bridge the gap between academic education and real-world AI competencies.
              </p>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-6">
              {DEMAND_CARDS.map(({ icon: Icon, title, description }) => (
                <div key={title} className="card-hover p-6 text-center">
                  <div className="w-12 h-12 rounded-2xl flex items-center justify-center mb-4 mx-auto bg-sand-200 text-ink-900">
                    <Icon size={22} />
                  </div>
                  <h3 className="font-display font-bold text-ink-900 text-base mb-2">{title}</h3>
                  <p className="text-sm text-ink-900/80 leading-relaxed">{description}</p>
                </div>
              ))}
            </div>
          </div>
        </section>

        {/* ── Partnership programs ─────────────────────────────────────────────── */}
        <section className="section-padding bg-sand-50 border-y border-sand-200">
          <div className="container-lg">
            <div className="text-center mb-14 max-w-2xl mx-auto">
              <span className="badge mb-4">Partnership Programs</span>
              <h2 className="section-title mb-4">A Partnership Designed for Academic Excellence</h2>
              <p className="section-subtitle">Every PAII certificate is PAII-branded — your institution sponsors real, industry-recognized access for your students and faculty, not a white-labeled copy of it.</p>
            </div>
            <div className="space-y-16">
              {PROGRAMS.map((p, i) => (
                <div key={p.title} className="grid grid-cols-1 lg:grid-cols-2 gap-12 items-center">
                  <div className={`relative rounded-2xl overflow-hidden shadow-card-hover h-72 lg:h-96 ${i % 2 === 1 ? "lg:order-2" : ""}`}>
                    <Image src={p.image} alt={p.imageAlt} fill sizes="(max-width: 1024px) 100vw, 50vw" className="object-cover" />
                    <a
                      href={`https://commons.wikimedia.org/wiki/${encodeURIComponent(p.imageCredit.title)}`}
                      target="_blank" rel="noopener noreferrer"
                      className="absolute bottom-2 right-3 text-[10px] tracking-wide text-white/50 hover:text-white/80 transition-colors"
                    >
                      Photo: {p.imageCredit.author} / Wikimedia Commons
                    </a>
                  </div>
                  <div className={i % 2 === 1 ? "lg:order-1" : ""}>
                    <div className="w-11 h-11 rounded-xl flex items-center justify-center mb-4 bg-teal-100 text-teal-700">
                      <p.icon size={20} />
                    </div>
                    <h3 className="text-xl sm:text-2xl font-display font-black text-ink-900 mb-3">{p.title}</h3>
                    <p className="text-sm text-ink-900/70 leading-relaxed mb-5">{p.description}</p>
                    <ul className="space-y-2.5">
                      {p.services.map((s) => (
                        <li key={s} className="flex gap-2.5 text-sm text-ink-900/80">
                          <CheckCircle2 size={16} className="text-teal-600 flex-shrink-0 mt-0.5" />
                          {s}
                        </li>
                      ))}
                    </ul>
                    {p.negotiated && (
                      <p className="text-xs text-ink-900/50 mt-5">Scope and availability are set by agreement during application review — nothing here is granted automatically.</p>
                    )}
                  </div>
                </div>
              ))}
            </div>
          </div>
        </section>

        {/* ── Benefits ─────────────────────────────────────────────────────────── */}
        <section className="section-padding bg-white">
          <div className="container-lg">
            <div className="text-center mb-14 max-w-2xl mx-auto">
              <span className="badge mb-4">Why Partner with PAII</span>
              <h2 className="section-title">Why Partner with PAII?</h2>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-5">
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

        {/* ── Partnership framework ────────────────────────────────────────────── */}
        <section className="section-padding bg-sand-50 border-y border-sand-200">
          <div className="container-lg">
            <div className="text-center mb-14 max-w-2xl mx-auto">
              <span className="badge mb-4">Partnership Framework</span>
              <h2 className="section-title mb-4">Flexible Partnership Models for Every Institution</h2>
              <p className="section-subtitle">Final scope and benefits are determined by PAII's institutional review and partnership agreement — submitting an application doesn't itself grant accreditation, certification authority, or authorization to deliver PAII programs.</p>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-6">
              {PARTNERSHIP_CATEGORIES.map((c) => (
                <div key={c.title} className="bg-white rounded-2xl border border-sand-300 shadow-card p-7 flex flex-col">
                  <h3 className="font-display font-black text-ink-900 text-lg mb-2.5">{c.title}</h3>
                  <p className="text-sm text-ink-900/70 leading-relaxed mb-6 flex-1">{c.description}</p>
                  <Link href="/institutions/apply" className="btn-outline justify-center text-sm !py-2.5">
                    Apply for Institutional Partnership
                  </Link>
                </div>
              ))}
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
            <Image src="/images/institutions/graduation-crowd.jpg" alt="A large commencement ceremony crowd in caps and gowns" fill sizes="100vw" className="object-cover" />
            <div className="absolute inset-0 bg-black/65" />
            <a
              href="https://commons.wikimedia.org/wiki/File:Camp_Randall_Stadium_during_graduation_-_graduates_getting_into_seats.jpg"
              target="_blank" rel="noopener noreferrer"
              className="absolute bottom-2 right-3 text-[10px] tracking-wide text-white/50 hover:text-white/80 transition-colors z-10"
            >
              Photo: Yinan Chen / Wikimedia Commons
            </a>
          </div>
          <div className="container-lg relative py-20 text-center max-w-2xl mx-auto">
            <GraduationCap size={32} className="text-teal-400 mx-auto mb-5" />
            <h2 className="text-3xl sm:text-4xl font-display font-black text-white mb-4 leading-tight">
              A real PAII credential, under your program
            </h2>
            <p className="text-white/80 leading-relaxed">
              Every certificate your students earn is PAII-branded and the same one issued to anyone else — verifiable, internationally recognized, and backed by PAII's own review. Your institution sponsors the access; PAII stands behind the credential.
            </p>
          </div>
        </section>

        {/* ── Application ──────────────────────────────────────────────────────── */}
        <section className="section-padding bg-sand-50 border-y border-sand-200">
          <div className="container-md text-center max-w-2xl mx-auto">
            <span className="badge mb-5">Get Started</span>
            <h2 className="text-3xl sm:text-4xl font-display font-black text-ink-900 mb-4 leading-tight">
              Become a PAII Academic Partner
            </h2>
            <p className="text-ink-900/70 mb-8">
              Join an international network committed to advancing artificial intelligence education. Submit your institution's application — PAII staff review every one personally, and you'll get a reference number to track it.
            </p>
            <Link href="/institutions/apply" className="btn-primary inline-flex items-center gap-2">
              Apply Now <ArrowRight size={16} className="rtl:-scale-x-100" />
            </Link>
          </div>
        </section>

        {/* ── Already a partner ────────────────────────────────────────────────── */}
        <section className="section-padding bg-white">
          <div className="container-md text-center max-w-2xl mx-auto">
            <span className="badge mb-5">Already a Partner</span>
            <h2 className="text-3xl sm:text-4xl font-display font-black text-ink-900 mb-4 leading-tight">
              Already a PAII Academic Partner?
            </h2>
            <p className="text-ink-900/70 mb-8">
              Sign in to manage your institution's PAII access — seats, students, faculty, and any certification deals in place for your program.
            </p>
            <a href={ACADEMIA_LOGIN_URL} className="btn-dark inline-flex items-center gap-2">
              Access Academic Portal <ArrowRight size={16} className="rtl:-scale-x-100" />
            </a>
          </div>
        </section>

        {/* ── Institutions on PAII ─────────────────────────────────────────────── */}
        <section className="section-padding bg-sand-50 border-y border-sand-200">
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
                      <div className="relative w-12 h-12 rounded-xl bg-sand-50 border border-sand-200 flex items-center justify-center mb-4 overflow-hidden">
                        {inst.logo_url ? (
                          <Image src={inst.logo_url} alt="" fill sizes="48px" className="object-contain" />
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
                          View <ArrowRight size={14} className="rtl:-scale-x-100" />
                        </span>
                      </div>
                    </Link>
                  ))}
                </div>
              </>
            )}
          </div>
        </section>

        {/* ── Academic network & resources ─────────────────────────────────────── */}
        <section className="section-padding bg-white">
          <div className="container-md text-center max-w-2xl mx-auto">
            <span className="badge mb-4">Academic Network</span>
            <h2 className="section-title mb-4">Join the PAII Academic Network</h2>
            <p className="section-subtitle mb-8">Resources for educators and researchers beyond a single partnership agreement.</p>
            <div className="flex flex-wrap items-center justify-center gap-3">
              <Link href="/blog" className="btn-outline !py-2.5 !px-5 text-sm">Thought Leadership & Research</Link>
              <Link href="/events" className="btn-outline !py-2.5 !px-5 text-sm">Conferences & Webinars</Link>
              <Link href="/glossary" className="btn-outline !py-2.5 !px-5 text-sm">AI Glossary</Link>
              <Link href="/study-guides" className="btn-outline !py-2.5 !px-5 text-sm">Study Guides & Resources</Link>
            </div>
            <p className="text-sm text-ink-900/50 mt-10">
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
            <Image src="/images/institutions/hero-campus.jpg" alt="A university building surrounded by cherry blossom trees" fill sizes="100vw" className="object-cover" />
            <div className="absolute inset-0 bg-black/70" />
            <a
              href="https://commons.wikimedia.org/wiki/File:Cherry_Blossoms_at_the_Quad_2026.jpg"
              target="_blank" rel="noopener noreferrer"
              className="absolute bottom-2 right-3 text-[10px] tracking-wide text-white/50 hover:text-white/80 transition-colors z-10"
            >
              Photo: Anemonemma / Wikimedia Commons
            </a>
          </div>
          <div className="container-lg relative py-20 text-center max-w-2xl mx-auto">
            <h2 className="text-3xl sm:text-4xl font-display font-black text-white mb-4 leading-tight">
              The Future of Education Is Intelligent. Build It With PAII.
            </h2>
            <p className="text-white/80 mb-8">
              Partner with the Professional Artificial Intelligence Institute to bring relevant AI education, professional development, and certification opportunities to your academic community.
            </p>
            <div className="flex flex-wrap items-center justify-center gap-3">
              <Link href="/institutions/apply" className="btn-primary inline-flex items-center gap-2">
                Become an Academic Partner <ArrowRight size={16} className="rtl:-scale-x-100" />
              </Link>
              <a href={ACADEMIA_LOGIN_URL} className="btn-outline-white inline-flex items-center gap-2">
                Access Academic Portal
              </a>
            </div>
          </div>
        </section>
      </main>
      <Footer />
    </>
  );
}
