import { api, ApiError } from "@/lib/api";

// Deleting a course permanently erases every student's progress and
// submissions in it. The API refuses (409) when the course is in use and
// says what would be lost; only after the admin confirms that second,
// specific warning is the delete repeated with ?force=true.

type Confirm = (opts: { title?: string; description: string; danger?: boolean; confirmLabel?: string }) => Promise<boolean>;

export interface DeleteImpact {
  enrollments: number;
  students_with_progress: number;
  required_by: string[];
}

function impactOf(err: unknown): DeleteImpact | null {
  if (!(err instanceof ApiError) || err.status !== 409) return null;
  const impact = (err.data as any)?.errors?.delete_impact;
  return impact ?? null;
}

export function describeImpact(i: DeleteImpact): string {
  const parts: string[] = [];
  if (i.enrollments > 0) parts.push(`${i.enrollments} enrolled student${i.enrollments === 1 ? "" : "s"}`);
  if (i.students_with_progress > 0) parts.push(`${i.students_with_progress} student${i.students_with_progress === 1 ? "" : "s"} with progress`);
  if (i.required_by.length > 0) parts.push(`required by ${i.required_by.join(", ")}`);
  return parts.join(", ");
}

// Returns true if the course was deleted, false if the admin backed out.
export async function deleteCourseGuarded(
  course: { id: string; title: string },
  token: string,
  confirm: Confirm,
): Promise<boolean> {
  try {
    await api.delete(`/admin/courses/${course.id}`, token);
    return true;
  } catch (err) {
    const impact = impactOf(err);
    if (!impact) throw err;
    const ok = await confirm({
      title: "This course is in use",
      description:
        `"${course.title}": ${describeImpact(impact)}. ` +
        "Deleting it permanently erases their progress, submissions and completion" +
        (impact.required_by.length ? `, and removes it from ${impact.required_by.join(", ")}'s required courses` : "") +
        ". Archive it instead to hide it while keeping their access. Delete anyway?",
      danger: true,
      confirmLabel: "Delete anyway",
    });
    if (!ok) return false;
    await api.delete(`/admin/courses/${course.id}?force=true`, token);
    return true;
  }
}
