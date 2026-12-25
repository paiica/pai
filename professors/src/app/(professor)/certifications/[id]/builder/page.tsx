"use client";

import "@/lib/course-builder-setup";
import { CertBuilderPage } from "@paii/course-builder/cert-builder";

// The certification builder is shared with the admin site; see
// packages/course-builder/src/cert-builder.tsx.
export default function ProfessorCertBuilderPage() {
  return <CertBuilderPage />;
}
