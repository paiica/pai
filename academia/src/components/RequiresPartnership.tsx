"use client";

import Link from "next/link";
import { Lock } from "lucide-react";
import { useAuthStore } from "@/store/auth.store";

// Several pages (Courses, Terms, Cohorts, Analytics, Billing) only make
// sense for the Partnership path — running your own authored courses.
// The sidebar already hides their nav links for Access-Pass-only
// institutions, but hiding a link doesn't stop a direct URL visit, and
// without this, those pages would either silently show empty data or
// throw a confusing "no active subscription" error. This is the actual
// access guard; the sidebar is just the common-case shortcut to it.
export function useHasPartnership(): boolean {
  const { memberships, currentInstitutionId } = useAuthStore();
  const current = memberships.find((m) => m.institution.id === currentInstitutionId) ?? memberships[0];
  return current?.institution.has_partnership ?? true;
}

export default function RequiresPartnership({ feature, children }: { feature: string; children: React.ReactNode }) {
  const hasPartnership = useHasPartnership();

  if (!hasPartnership) {
    return (
      <div className="p-6 lg:p-8">
        <div className="card p-12 text-center">
          <Lock size={32} className="text-slate-200 mx-auto mb-3" />
          <p className="font-semibold text-slate-500">{feature} isn't available on your plan</p>
          <p className="text-slate-400 text-sm mt-1.5 max-w-sm mx-auto">
            Your institution is on Access Pass only. Head to <Link href="/access-pass" className="text-navy-600 font-semibold hover:underline">Access Pass</Link> to manage seats and students, or contact PAII to add Partnership.
          </p>
        </div>
      </div>
    );
  }

  return <>{children}</>;
}
