import { pageMetadata } from "@/lib/seo";
import { getTranslations } from "next-intl/server";
import Navbar from "@/components/layout/Navbar";
import Footer from "@/components/layout/Footer";
import Breadcrumbs from "@/components/layout/Breadcrumbs";
import { CheckCircle2, AlertTriangle, XCircle } from "lucide-react";

const API = process.env.NEXT_PUBLIC_API_URL || "http://localhost:4000/api/v1";

type Component = { id: string; name: string; status: string };
type Incident = { id: string; title: string; severity: string; public_summary: string; detected_at: string; resolved_at: string | null };

async function getStatus(): Promise<{ components: Component[]; incidents: Incident[] }> {
  try {
    const res = await fetch(`${API}/status/public`, { next: { revalidate: 30 } });
    if (!res.ok) return { components: [], incidents: [] };
    const json = await res.json();
    return json?.data ?? { components: [], incidents: [] };
  } catch {
    return { components: [], incidents: [] };
  }
}

const STATUS_META: Record<string, { label: string; icon: typeof CheckCircle2; className: string }> = {
  operational: { label: "Operational", icon: CheckCircle2, className: "text-emerald-600" },
  degraded: { label: "Degraded Performance", icon: AlertTriangle, className: "text-amber-600" },
  outage: { label: "Outage", icon: XCircle, className: "text-red-600" },
};

export const metadata = pageMetadata({
  title: "System Status | PAII",
  description: "Current operational status of PAII's systems, and a history of past incidents.",
});

export default async function StatusPage() {
  const tc = await getTranslations("Common");
  const breadcrumb = [{ label: tc("home"), href: "/" }, { label: "System Status" }];
  const { components, incidents } = await getStatus();
  const overall = components.some((c) => c.status === "outage")
    ? "outage"
    : components.some((c) => c.status === "degraded")
      ? "degraded"
      : "operational";
  const OverallIcon = STATUS_META[overall].icon;

  return (
    <>
      <Navbar />
      <main id="main-content" tabIndex={-1}>
        <section className="pb-20 bg-hero-dark relative overflow-hidden" style={{ paddingTop: "calc(var(--header-height, 88px) + 48px)" }}>
          <div className="container-md relative text-center">
            <div className="flex justify-center">
              <Breadcrumbs items={breadcrumb} />
            </div>
            <span className="badge-dark mb-5">System Status</span>
            <div className={`flex items-center justify-center gap-2 text-2xl sm:text-3xl font-display font-black text-white mb-3`}>
              <OverallIcon size={28} className={STATUS_META[overall].className} />
              {overall === "operational" ? "All Systems Operational" : STATUS_META[overall].label}
            </div>
            <p className="text-white/80 text-sm">Updated automatically — refresh for the latest status.</p>
          </div>
        </section>

        <section className="section-padding bg-white">
          <div className="container-md">
            <h2 className="section-title mb-8">Components</h2>
            <div className="space-y-2 mb-16">
              {components.map((c) => {
                const meta = STATUS_META[c.status] ?? STATUS_META.operational;
                const Icon = meta.icon;
                return (
                  <div key={c.id} className="flex items-center justify-between p-4 rounded-xl border border-sand-200 bg-sand-50">
                    <span className="text-sm font-semibold text-ink-900">{c.name}</span>
                    <span className={`flex items-center gap-1.5 text-sm font-semibold ${meta.className}`}>
                      <Icon size={16} /> {meta.label}
                    </span>
                  </div>
                );
              })}
              {components.length === 0 && (
                <p className="text-sm text-ink-900/60">No components configured yet.</p>
              )}
            </div>

            <h2 className="section-title mb-8">Incident History</h2>
            <div className="space-y-4">
              {incidents.map((inc) => (
                <div key={inc.id} className="p-5 rounded-xl border border-sand-200">
                  <div className="flex items-center justify-between mb-1.5">
                    <span className="font-display font-bold text-ink-900">{inc.title}</span>
                    <span className="text-xs font-semibold uppercase tracking-wide text-ink-900/50">{inc.severity}</span>
                  </div>
                  <div className="text-xs text-ink-900/50 mb-2">
                    {new Date(inc.detected_at).toLocaleString()}
                    {inc.resolved_at ? ` — resolved ${new Date(inc.resolved_at).toLocaleString()}` : " — ongoing"}
                  </div>
                  {inc.public_summary && <p className="text-sm text-ink-900/80 leading-relaxed">{inc.public_summary}</p>}
                </div>
              ))}
              {incidents.length === 0 && (
                <p className="text-sm text-ink-900/60">No incidents reported.</p>
              )}
            </div>
          </div>
        </section>
      </main>
      <Footer />
    </>
  );
}
