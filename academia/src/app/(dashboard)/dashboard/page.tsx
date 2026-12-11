"use client";

import Link from "next/link";
import useSWR from "swr";
import { Users2, GraduationCap, BookOpen, Loader2, Copy, ExternalLink, Check, AlertTriangle, Clock, Ticket } from "lucide-react";
import { useState } from "react";
import toast from "react-hot-toast";
import { useAuthStore } from "@/store/auth.store";
import { api } from "@/lib/api";
import { formatDateTime } from "@/lib/utils";
import { describeActivity } from "@/lib/activity";
import type { InstitutionDashboard } from "@/types";

function KPICard({ icon: Icon, label, value, valueColor = "text-navy-900", iconColor = "text-navy-700", iconBg = "bg-navy-50" }: {
  icon: any; label: string; value: number; valueColor?: string; iconColor?: string; iconBg?: string;
}) {
  return (
    <div className="card p-5 flex items-center gap-4">
      <div className={`w-11 h-11 rounded-xl flex items-center justify-center flex-shrink-0 ${iconBg}`}>
        <Icon size={20} className={iconColor} />
      </div>
      <div>
        <p className={`text-2xl font-display font-black ${valueColor}`}>{value}</p>
        <p className="text-xs text-slate-500">{label}</p>
      </div>
    </div>
  );
}

export default function DashboardPage() {
  const { accessToken, currentInstitutionId } = useAuthStore();
  const [copied, setCopied] = useState(false);

  const { data, isLoading } = useSWR(
    accessToken && currentInstitutionId ? [`/institutions/${currentInstitutionId}/dashboard`, accessToken] : null,
    ([url, token]) => api.get<InstitutionDashboard>(url, token),
  );

  const hasAccessPass = data?.institution.has_access_pass ?? false;
  const { data: seatLicense } = useSWR(
    accessToken && currentInstitutionId && hasAccessPass ? [`/institutions/${currentInstitutionId}/access-pass`, accessToken] : null,
    ([url, token]) => api.get<any>(url, token),
  );

  if (isLoading || !data) {
    return <div className="p-8 flex justify-center"><Loader2 className="animate-spin text-slate-300" size={28} /></div>;
  }

  function copyCode() {
    navigator.clipboard.writeText(data!.institution.code);
    setCopied(true);
    toast.success("Institution code copied");
    setTimeout(() => setCopied(false), 1500);
  }

  const hasPartnership = data.institution.has_partnership;
  const storefrontUrl = `${process.env.NEXT_PUBLIC_MARKETING_URL || "https://paii.ca"}/institutions/${data.institution.slug}`;
  const onboardingSteps = [
    { done: data.onboarding.has_professors, label: "Invite your first staff member or admin", href: "/staff" },
    ...(hasPartnership ? [{ done: data.onboarding.has_active_subscription, label: "Subscribe to a package", href: "/billing" }] : []),
    ...(hasAccessPass ? [{ done: (seatLicense?.seats_purchased ?? 0) > 0, label: "Buy your first Access Pass seats", href: "/access-pass" }] : []),
    { done: data.onboarding.sso_enabled, label: "Set up single sign-on (optional)", href: "/settings" },
  ];
  const incomplete = onboardingSteps.filter((s) => !s.done);

  const kpis = [
    { icon: Users2, label: "Staff & Admins", value: data.professor_count },
    { icon: GraduationCap, label: "Students", value: data.student_count },
    ...(hasPartnership ? [{ icon: BookOpen, label: "Courses", value: data.course_count }] : []),
    ...(hasAccessPass && seatLicense ? [
      { icon: Ticket, label: "Seats Used", value: seatLicense.seats_used, valueColor: "text-slate-500", iconColor: "text-slate-400", iconBg: "bg-slate-100" },
      { icon: Ticket, label: "Seats Available", value: seatLicense.seats_available, valueColor: "text-teal-600", iconColor: "text-teal-600", iconBg: "bg-teal-50" },
    ] : []),
  ];

  return (
    <div className="p-6 lg:p-8 space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h2 className="text-xl font-display font-black text-navy-900">{data.institution.name}</h2>
          <span className={`inline-flex text-[10px] font-bold uppercase px-2 py-0.5 rounded-full mt-1 ${data.institution.status === "active" ? "bg-emerald-50 text-emerald-700" : "bg-slate-100 text-slate-500"}`}>
            {data.institution.status}
          </span>
        </div>
        <div className="flex items-center gap-2">
          <button onClick={copyCode} className="btn-outline !py-2 !px-3 !text-xs flex items-center gap-1.5">
            {copied ? <Check size={12} className="text-emerald-600" /> : <Copy size={12} />}
            Code: <span className="font-mono font-semibold">{data.institution.code}</span>
          </button>
          <a href={storefrontUrl} target="_blank" rel="noopener noreferrer" className="btn-outline !py-2 !px-3 !text-xs flex items-center gap-1.5">
            <ExternalLink size={12} /> View public page
          </a>
        </div>
      </div>

      {data.subscription_status === "past_due" && (
        <div className="card p-4 bg-red-50 border-red-200 flex items-center gap-3">
          <AlertTriangle size={18} className="text-red-600 shrink-0" />
          <div className="flex-1">
            <p className="text-sm text-red-800 font-semibold">Your last payment failed</p>
            <p className="text-xs text-red-700">Update your payment method to keep your subscription active.</p>
          </div>
          <Link href="/billing" className="btn-primary !bg-red-600 hover:!bg-red-700 !py-1.5 !px-3 !text-xs">Go to Billing</Link>
        </div>
      )}

      {incomplete.length > 0 && (
        <div className="card p-5">
          <p className="font-semibold text-navy-900 text-sm mb-3">Get set up</p>
          <div className="space-y-2">
            {onboardingSteps.map((s) => (
              <Link key={s.label} href={s.href} className={`flex items-center gap-2.5 text-sm rounded-xl px-3 py-2 transition-colors ${s.done ? "text-slate-400" : "text-navy-700 hover:bg-slate-50"}`}>
                <span className={`w-4 h-4 rounded-full border-2 flex items-center justify-center shrink-0 ${s.done ? "bg-emerald-500 border-emerald-500" : "border-slate-300"}`}>
                  {s.done && <Check size={10} className="text-white" />}
                </span>
                <span className={s.done ? "line-through" : ""}>{s.label}</span>
              </Link>
            ))}
          </div>
        </div>
      )}

      {data.pending_invite_count > 0 && (
        <div className="card p-4 bg-amber-50 border-amber-200 flex items-center gap-3">
          <Clock size={16} className="text-amber-600 shrink-0" />
          <p className="text-sm text-amber-800">
            {data.pending_invite_count} pending invite{data.pending_invite_count === 1 ? "" : "s"} awaiting acceptance.
          </p>
          <Link href="/staff" className="text-xs font-semibold text-amber-800 underline underline-offset-2 ml-auto">View</Link>
        </div>
      )}

      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-4">
        {kpis.map((k, i) => (
          <KPICard key={i} icon={k.icon} label={k.label} value={k.value} valueColor={k.valueColor} iconColor={k.iconColor} iconBg={k.iconBg} />
        ))}
      </div>

      <div className="card p-5">
        <div className="flex items-center justify-between mb-3">
          <p className="font-semibold text-navy-900 text-sm">Recent Activity</p>
          <Link href="/activity" className="text-xs font-semibold text-navy-600 hover:text-navy-800">View all</Link>
        </div>
        {data.recent_activity.length === 0 ? (
          <p className="text-sm text-slate-400">Nothing yet — activity will show up here as you use the portal.</p>
        ) : (
          <div className="divide-y divide-slate-100">
            {data.recent_activity.map((a) => (
              <div key={a.id} className="py-2.5 flex items-center justify-between text-sm gap-3">
                <span className="text-slate-700">{describeActivity(a)}</span>
                <span className="text-xs text-slate-400 shrink-0">{formatDateTime(a.created_at)}</span>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
