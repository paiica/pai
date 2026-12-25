"use client";

import "@/lib/course-builder-setup";
import { CertBuilderPage } from "@paii/course-builder/cert-builder";
import ClearBuildButton from "@/components/ClearBuildButton";

// The certification builder is shared with the professors site; see
// packages/course-builder/src/cert-builder.tsx. Only admins can clear a
// whole certification's build in one go.
export default function AdminCertBuilderPage() {
  return (
    <CertBuilderPage
      renderClearBuild={({ certId, certTitle, token, moduleCount, onCleared }) => (
        <ClearBuildButton
          deleteUrl={`/prof/certifications/${certId}/modules`}
          token={token}
          entityLabel={certTitle}
          moduleCount={moduleCount}
          onCleared={onCleared}
        />
      )}
    />
  );
}
