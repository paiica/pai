"use client";

import { useCallback, useMemo } from "react";
import { useParams } from "next/navigation";
import useSWR, { useSWRConfig } from "swr";
import { GraduationCap } from "lucide-react";
import { useAuthStore } from "@/store/auth.store";
import { api } from "@/lib/api";
import PlayerShell from "@/components/player/PlayerShell";
import type { PlayerGroup, PlayerModule } from "@/components/player/types";

// Certification player — adapter over the shared PlayerShell. Fetches the
// certification outline (GET /learn/:enrollmentId, unchanged) and maps it
// into the shell's shapes. Notes and the AI Professor use /learn.

function fetcher(url: string, token: string) {
  return api.get<any>(url, token).then((r) => r.data);
}

export default function CertificationPlayerLayout({ children }: { children: React.ReactNode }) {
  const { enrollmentId } = useParams<{ enrollmentId: string }>();
  const token = useAuthStore((s) => s.accessToken)!;

  const { data, mutate } = useSWR(
    token && enrollmentId ? [`/learn/${enrollmentId}`, token] : null,
    ([url, t]) => fetcher(url, t)
  );
  const { mutate: mutateGlobal } = useSWRConfig();

  // Used when the student moves on with Next: marks the lesson being left
  // complete, then refreshes the outline (sidebar ticks, percentage) and
  // that lesson's own cached page so going back shows it as completed.
  const completeLesson = useCallback(async (lessonId: string) => {
    const lessonUrl = `/learn/${enrollmentId}/lesson/${lessonId}`;
    await api.post<any>(`${lessonUrl}/complete`, {}, token);
    mutate();
    mutateGlobal([lessonUrl, token]);
  }, [enrollmentId, token, mutate, mutateGlobal]);

  const cert = data?.certification;
  const modules: PlayerModule[] = data?.modules ?? [];
  const linkedCourses: any[] = data?.linked_courses ?? [];

  // Free required courses merge their modules straight into this player's
  // `modules` array (tagged _source_course_id) alongside the certification's
  // own native modules — group them back by source course so the sidebar can
  // show one course's modules at a time (not one long merged list) and the
  // "up next" card can tell when a lesson crosses into a different course.
  // The AI Professor toggle is per certification AND per bundled course.
  const groups = useMemo(() => {
    const result: PlayerGroup[] = [];
    const nativeCertModules = modules.filter((m) => !m._source_course_id);
    if (nativeCertModules.length > 0) {
      result.push({
        key: "cert",
        label: cert?.title ?? "Certification",
        modules: nativeCertModules,
        aiProfessorEnabled: !!cert?.ai_professor_enabled,
      });
    }
    for (const course of linkedCourses) {
      const courseModules = modules.filter((m) => m._source_course_id === course.id);
      if (courseModules.length > 0) {
        result.push({
          key: course.id,
          label: course.title,
          modules: courseModules,
          aiProfessorEnabled: !!course.ai_professor_enabled,
        });
      }
    }
    return result;
  }, [modules, linkedCourses, cert?.title, cert?.ai_professor_enabled]);

  return (
    <PlayerShell
      enrollmentId={enrollmentId}
      token={token}
      basePath={`/learn/${enrollmentId}`}
      apiBasePath="/learn"
      title={cert?.title}
      titleIcon={GraduationCap}
      backLinks={[
        { href: "/learn", label: "My Courses" },
        { href: `/learn/${enrollmentId}`, label: cert?.acronym ?? "Overview" },
      ]}
      modules={modules}
      groups={groups}
      showCompletion
      completeLesson={completeLesson}
    >
      {children}
    </PlayerShell>
  );
}
