"use client";

import { useCallback, useMemo } from "react";
import { useParams } from "next/navigation";
import useSWR, { useSWRConfig } from "swr";
import { BookOpen } from "lucide-react";
import { useAuthStore } from "@/store/auth.store";
import { api } from "@/lib/api";
import PlayerShell from "@/components/player/PlayerShell";
import type { PlayerBackLink, PlayerGroup, PlayerModule } from "@/components/player/types";

// Prep-course player — adapter over the shared PlayerShell. Fetches the
// course outline (GET /prep-courses/learn/:enrollmentId, unchanged) and maps
// it into the shell's shapes: one course, so one group. Notes and the AI
// Professor use /prep-courses/learn. Each outline lesson carries
// `completed`, so the sidebar shows ticks and the course percentage.

function fetcher(url: string, token: string) {
  return api.get<any>(url, token).then((r) => r.data ?? r);
}

export default function CoursePrepPlayerLayout({ children }: { children: React.ReactNode }) {
  const { enrollmentId } = useParams<{ enrollmentId: string }>();
  const token = useAuthStore((s) => s.accessToken)!;

  const { data, mutate } = useSWR(
    token && enrollmentId ? [`/prep-courses/learn/${enrollmentId}`, token] : null,
    ([url, t]) => fetcher(url, t)
  );
  const { mutate: mutateGlobal } = useSWRConfig();

  // Used when the student moves on with Next: marks the lesson being left
  // complete, then refreshes the outline (sidebar ticks, percentage) and
  // that lesson's own cached page so going back shows it as completed.
  const completeLesson = useCallback(async (lessonId: string) => {
    const lessonUrl = `/prep-courses/learn/${enrollmentId}/lesson/${lessonId}`;
    await api.post<any>(`${lessonUrl}/complete`, {}, token);
    mutate();
    mutateGlobal([lessonUrl, token]);
  }, [enrollmentId, token, mutate, mutateGlobal]);

  const modules: PlayerModule[] = data?.modules ?? [];
  const groups = useMemo<PlayerGroup[]>(
    () => [{
      key: "course",
      label: data?.title ?? "",
      modules,
      aiProfessorEnabled: !!data?.ai_professor_enabled,
    }],
    [modules, data?.title, data?.ai_professor_enabled]
  );

  // Bundled into a Program the student is enrolled in → back to the program
  // dashboard instead of "My Courses".
  const backLinks: PlayerBackLink[] = [
    data?.program
      ? { href: `/programs/${data.program.id}`, label: data.program.title, title: data.program.title }
      : { href: "/learn", label: "My Courses" },
    { href: `/learn/course/${enrollmentId}`, label: "Overview" },
  ];

  return (
    <PlayerShell
      enrollmentId={enrollmentId}
      token={token}
      basePath={`/learn/course/${enrollmentId}`}
      apiBasePath="/prep-courses/learn"
      title={data?.title}
      titleIcon={BookOpen}
      backLinks={backLinks}
      modules={modules}
      groups={groups}
      showCompletion
      completeLesson={completeLesson}
    >
      {children}
    </PlayerShell>
  );
}
