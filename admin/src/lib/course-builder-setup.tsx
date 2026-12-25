"use client";

import dynamic from "next/dynamic";
import { configureCourseBuilder, type HtmlCodeEditorProps } from "@paii/course-builder";
import { api } from "@/lib/api";
import { useAuthStore } from "@/store/auth.store";

// Connects the shared builder package (@paii/course-builder) to this site's
// API client, auth store and editors. Imported for its side effect by every
// builder page.

const RichTextEditor = dynamic(
  () => import("@/components/RichTextEditor"),
  { ssr: false, loading: () => <div className="h-72 bg-slate-50 animate-pulse rounded-xl" /> }
);

const MonacoEditor = dynamic(
  () => import("@monaco-editor/react").then((m) => m.default),
  { ssr: false, loading: () => <div className="h-48 bg-slate-50 animate-pulse rounded-lg" /> }
);

function HtmlCodeEditor({ value, onChange, height }: HtmlCodeEditorProps) {
  return (
    <MonacoEditor
      height={height}
      language="html"
      value={value}
      onChange={(v) => onChange(v ?? "")}
      options={{
        minimap: { enabled: false },
        fontSize: 13,
        lineNumbers: "off",
        wordWrap: "on",
        scrollBeyondLastLine: false,
        padding: { top: 10, bottom: 10 },
        folding: false,
        glyphMargin: false,
        lineDecorationsWidth: 8,
        renderLineHighlight: "none",
        overviewRulerLanes: 0,
      }}
    />
  );
}

configureCourseBuilder({
  api,
  useAccessToken: () => useAuthStore((s) => s.accessToken),
  refreshAccessToken: async () => {
    const ok = await useAuthStore.getState().refreshTokens();
    return ok ? useAuthStore.getState().accessToken : null;
  },
  RichTextEditor,
  HtmlCodeEditor,
});
