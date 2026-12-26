"use client";

import { useEffect } from "react";
import { useParams, useRouter } from "next/navigation";
import useSWR from "swr";
import { useAuthStore } from "@/store/auth.store";
import { api } from "@/lib/api";
import LessonLoading from "@/components/player/lesson/LessonLoading";

// "Continue" on a course: straight into the lesson the student stopped at
// (resume_lesson_id from the outline: the last lesson opened, or the next
// unfinished one if that's done), or the overview once every lesson is
// complete. Same SWR key as this player's layout, so the outline is
// fetched once.
export default function CourseContinuePage() {
  const { enrollmentId } = useParams<{ enrollmentId: string }>();
  const router = useRouter();
  const token = useAuthStore((s) => s.accessToken)!;

  const { data, error } = useSWR(
    token && enrollmentId ? [`/prep-courses/learn/${enrollmentId}`, token] : null,
    ([url, t]) => api.get<any>(url, t).then((r) => r.data ?? r),
  );

  // If the outline can't load, the overview page shows what went wrong.
  useEffect(() => {
    if (error && !data) router.replace(`/learn/course/${enrollmentId}`);
  }, [error, data, enrollmentId, router]);

  useEffect(() => {
    if (!data) return;
    const target = data.resume_lesson_id
      ? `/learn/course/${enrollmentId}/lesson/${data.resume_lesson_id}`
      : `/learn/course/${enrollmentId}`;
    router.replace(target);
  }, [data, enrollmentId, router]);

  return <LessonLoading />;
}
