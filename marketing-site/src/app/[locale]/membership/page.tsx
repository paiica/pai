import type { Metadata } from "next";
import { pageMetadata } from "@/lib/seo";
import { getLocale } from "next-intl/server";
import Navbar from "@/components/layout/Navbar";
import Footer from "@/components/layout/Footer";
import Breadcrumbs from "@/components/layout/Breadcrumbs";
import PageHero, { type PageHeroProps } from "@/components/sections/PageHero";
import PageBlocks from "@/components/blocks/PageBlocks";
import MembershipPlanCard from "./MembershipPlanCard";
import {
  BookOpen, Award, Presentation, ShieldCheck, FlaskConical, Users, Briefcase, Gift,
} from "lucide-react";

const API = process.env.NEXT_PUBLIC_API_URL || "http://localhost:4000/api/v1";

type CmsPage = PageHeroProps & { hero_enabled: boolean; title?: string; meta_description?: string; blocks?: any[] };

const BENEFIT_ICONS: Record<string, any> = {
  "Free Access to Selected Courses": BookOpen,
  "Exclusive Certification Discounts": Award,
  "Professional Development Events": Presentation,
  "Digital PAII Membership Credential": ShieldCheck,
  "AI Research and Resources": FlaskConical,
  "PAII Professional Community": Users,
  "Career Development Resources": Briefcase,
  "Exclusive Member Offers": Gift,
};

const FALLBACK_BENEFITS = [
  { title: "Free Access to Selected Courses", description: "Access courses designated as free for PAII members, according to their membership plan." },
  { title: "Exclusive Certification Discounts", description: "Receive special discounts on PAII professional certifications and certificate programs." },
  { title: "Professional Development Events", description: "Participate in selected webinars, workshops, expert talks, and AI events." },
  { title: "Digital PAII Membership Credential", description: "Receive a verifiable digital membership credential demonstrating your active membership." },
  { title: "AI Research and Resources", description: "Access selected research materials, industry reports, guides, publications, and educational resources." },
  { title: "Career Development Resources", description: "Access career resources, professional development guidance, and selected industry opportunities." },
  { title: "Exclusive Member Offers", description: "Receive special offers from PAII and participating technology and education partners, subject to availability." },
];

const FAQS = [
  { q: "What is PAII Membership?", a: "PAII Membership is a paid or complimentary subscription that unlocks free and discounted access to PAII courses and certifications, professional development resources, and exclusive member benefits." },
  { q: "Who can become a member?", a: "Any PAII student can become a member, whether or not they've purchased a course or certification before." },
  { q: "What benefits do members receive?", a: "Benefits vary by plan and are configured by PAII — they typically include free courses, certification discounts, research resources, career resources, and partner offers." },
  { q: "Are courses free for members?", a: "Only the specific courses included in your membership plan are free. Other courses may still require payment or be discounted, depending on your plan." },
  { q: "Do members receive discounts on certifications?", a: "Yes, where configured by your plan. Membership never grants a certification automatically — you still need to meet the certification's academic and assessment requirements." },
  { q: "How long does membership last?", a: "Depends on the plan: monthly, annual, lifetime, or a custom duration set by PAII." },
  { q: "How can I renew my membership?", a: "You can renew from your membership dashboard once logged in. Recurring plans renew automatically unless you cancel." },
  { q: "Can I verify my PAII membership?", a: "Yes — every membership has a public verification page and a QR code on its digital credential." },
  { q: "Can I become a member without purchasing a course?", a: "Yes, membership is independent of any individual course or certification purchase." },
];

async function getCmsPage(locale: string): Promise<CmsPage | null> {
  try {
    const res = await fetch(`${API}/pages/public/membership?lang=${locale}`, { cache: "no-store" });
    if (!res.ok) return null;
    const json = await res.json();
    return (json.data ?? json) as CmsPage;
  } catch {
    return null;
  }
}

async function getPlans(): Promise<any[]> {
  try {
    const res = await fetch(`${API}/membership-plans`, { cache: "no-store" });
    if (!res.ok) return [];
    const json = await res.json();
    return json.data ?? json ?? [];
  } catch {
    return [];
  }
}

export async function generateMetadata(): Promise<Metadata> {
  const locale = await getLocale();
  const cms = await getCmsPage(locale);
  const title = cms?.title || "PAII Membership — Professional Artificial Intelligence Institute";
  const description = cms?.meta_description || "Join a growing community of artificial intelligence professionals. Access exclusive learning resources, professional development, member benefits, and special savings.";
  return pageMetadata({
    title,
    description,
    path: "/membership",
    locale,
  });
}

export default async function MembershipPage() {
  const locale = await getLocale();
  const cms = await getCmsPage(locale);
  const plans = await getPlans();
  const breadcrumb = [{ label: "Home", href: "/" }, { label: "Membership" }];

  // Deduplicate the benefit catalog across every published plan, falling
  // back to the spec's suggested benefit set if no plan has any configured
  // yet — never fabricated content, just an honest starting point an admin
  // is expected to edit via the Membership Benefits admin page.
  const liveBenefits = Array.from(
    new Map(plans.flatMap((p) => p.benefits ?? []).map((pb: any) => [pb.benefit.id, pb.benefit])).values(),
  );
  const benefits = liveBenefits.length > 0 ? liveBenefits : FALLBACK_BENEFITS;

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
              <span className="badge-dark mb-5">PAII Membership</span>
              <h1 className="text-4xl sm:text-5xl font-display font-black text-white mb-5 max-w-3xl mx-auto">
                Become a Member of the Professional Artificial Intelligence Institute
              </h1>
              <p className="text-lg text-white/80 max-w-2xl mx-auto mb-8">
                Join a growing community of artificial intelligence professionals, learners, and innovators. Access exclusive educational resources, professional development opportunities, member benefits, and special savings.
              </p>
              <div className="flex items-center justify-center gap-3 flex-wrap">
                <a href="#plans" className="btn-dark !py-3 !px-6 !text-sm">Become a Member</a>
                <a href="#benefits" className="btn-outline !py-3 !px-6 !text-sm !border-white !text-white hover:!bg-white/10">Explore Membership Benefits</a>
              </div>
            </div>
          </section>
        )}

        {/* Benefits */}
        <section id="benefits" className="section-padding bg-white">
          <div className="container-lg">
            <h2 className="text-3xl font-display font-black text-ink-900 text-center mb-3">Membership Benefits</h2>
            <p className="text-slate-500 text-center max-w-2xl mx-auto mb-12">Every membership plan is built around real, configurable benefits — set entirely by PAII.</p>
            <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-5">
              {benefits.map((b: any, i: number) => {
                const Icon = BENEFIT_ICONS[b.title] ?? Gift;
                return (
                  <div key={b.id ?? i} className="card-base p-6">
                    <div className="w-11 h-11 bg-sand-100 rounded-2xl flex items-center justify-center mb-4">
                      <Icon size={20} className="text-ink-900" />
                    </div>
                    <p className="font-display font-bold text-ink-900 text-sm mb-1.5">{b.title}</p>
                    {b.description && <p className="text-xs text-slate-500 leading-relaxed">{b.description}</p>}
                  </div>
                );
              })}
            </div>
          </div>
        </section>

        {/* Plans & Pricing */}
        <section id="plans" className="section-padding bg-sand-50">
          <div className="container-lg">
            <h2 className="text-3xl font-display font-black text-ink-900 text-center mb-3">Membership Plans</h2>
            <p className="text-slate-500 text-center max-w-2xl mx-auto mb-12">Choose the plan that fits your AI journey — prices and benefits are always kept current.</p>

            {plans.length === 0 ? (
              <div className="card-base p-12 text-center max-w-md mx-auto">
                <p className="text-slate-500">No membership plans are available right now — check back soon.</p>
              </div>
            ) : (
              <div className={`grid gap-6 ${plans.length > 1 ? "sm:grid-cols-2 lg:grid-cols-3" : "max-w-sm mx-auto"}`}>
                {plans.map((plan: any) => (
                  <MembershipPlanCard key={plan.id} plan={plan} />
                ))}
              </div>
            )}

            {plans.length > 1 && (
              <div className="mt-16 overflow-x-auto">
                <table className="w-full text-sm bg-white rounded-2xl overflow-hidden border border-sand-200">
                  <thead>
                    <tr className="bg-sand-100">
                      <th className="text-left px-5 py-3 font-display font-bold text-ink-900">Plan</th>
                      <th className="text-left px-5 py-3 font-display font-bold text-ink-900">Price</th>
                      <th className="text-left px-5 py-3 font-display font-bold text-ink-900">Duration</th>
                      <th className="text-left px-5 py-3 font-display font-bold text-ink-900">Free Courses</th>
                      <th className="text-left px-5 py-3 font-display font-bold text-ink-900">Discounts</th>
                    </tr>
                  </thead>
                  <tbody>
                    {plans.map((plan: any) => (
                      <tr key={plan.id} className="border-t border-sand-100">
                        <td className="px-5 py-3 font-semibold text-ink-900">{plan.name}</td>
                        <td className="px-5 py-3 text-slate-600">${Number(plan.promotional_price ?? plan.price).toFixed(2)} {plan.currency}</td>
                        <td className="px-5 py-3 text-slate-600">{plan.billing_frequency.replace("_", " ")}</td>
                        <td className="px-5 py-3 text-slate-600">{plan.free_courses?.length ?? 0}</td>
                        <td className="px-5 py-3 text-slate-600">{plan.discount_rules?.length ?? 0} rule(s)</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </section>

        {/* FAQ */}
        <section className="section-padding bg-white">
          <div className="max-w-3xl mx-auto px-4">
            <h2 className="text-3xl font-display font-black text-ink-900 text-center mb-10">Frequently Asked Questions</h2>
            <div className="space-y-3">
              {FAQS.map((f, i) => (
                <details key={i} className="card-base p-5 group">
                  <summary className="font-display font-bold text-ink-900 text-sm cursor-pointer list-none flex items-center justify-between">
                    {f.q}
                    <span className="text-slate-400 group-open:rotate-45 transition-transform">+</span>
                  </summary>
                  <p className="text-sm text-slate-500 mt-3 leading-relaxed">{f.a}</p>
                </details>
              ))}
            </div>
          </div>
        </section>

        <PageBlocks blocks={cms?.blocks ?? []} />
      </main>
      <Footer />
    </>
  );
}
