import Link from "next/link";
import { CheckCircle, Clock } from "lucide-react";
import { cn } from "@/lib/utils";
import ResourceList from "./ResourceList";

/**
 * The page around a lesson's content, the same in both players:
 * breadcrumb, type/duration/completed badges, title and description, the
 * content itself, then the lesson's resources. `fullBleed` drops the
 * narrow reading column for lessons that embed a whole hosted page.
 */
export default function LessonFrame({
  lesson, fullBleed, overviewHref, overviewLabel, moduleTitle, completed,
  footer, children,
}: {
  lesson: any;
  fullBleed: boolean;
  overviewHref: string;
  overviewLabel: string;
  moduleTitle?: string | null;
  /** Shows a "Completed" badge; leave undefined where progress isn't tracked. */
  completed?: boolean;
  footer?: React.ReactNode;
  children: React.ReactNode;
}) {
  const column = !fullBleed && "max-w-3xl mx-auto";
  const type: string = lesson.type ?? "";

  return (
    <div className="px-6 py-8">
      {/* Breadcrumb */}
      <nav aria-label="Breadcrumb" className={cn("flex items-center gap-2 text-xs text-slate-400 mb-6 min-w-0", column)}>
        <Link href={overviewHref} className="hover:text-navy-700 transition-colors whitespace-nowrap">
          {overviewLabel}
        </Link>
        {moduleTitle && (
          <>
            <span>/</span>
            <span className="text-slate-600 truncate">{moduleTitle}</span>
          </>
        )}
        <span>/</span>
        <span className="text-navy-900 font-medium truncate">{lesson.title}</span>
      </nav>

      {/* Lesson header */}
      <div className={cn("mb-7", column)}>
        <div className="flex items-center gap-2 mb-2 flex-wrap">
          <span className="badge bg-slate-100 text-slate-600 capitalize">{type.replace("_", " ")}</span>
          {lesson.duration_minutes > 0 && (
            <span className="text-sm text-slate-400 flex items-center gap-1">
              <Clock size={12} /> {lesson.duration_minutes} min
            </span>
          )}
          {completed && (
            <span className="badge bg-emerald-100 text-emerald-700 flex items-center gap-1">
              <CheckCircle size={11} /> Completed
            </span>
          )}
        </div>
        <h1 className="text-2xl font-display font-black text-navy-900 leading-tight">{lesson.title}</h1>
        {lesson.description && (
          <p className="text-slate-500 mt-1.5 text-sm leading-relaxed">{lesson.description}</p>
        )}
      </div>

      {/* Content */}
      <div className={cn("mb-8", column)}>{children}</div>

      {lesson.resources?.length > 0 && (
        <div className={cn("mb-8", column)}>
          <ResourceList resources={lesson.resources} />
        </div>
      )}

      {footer && <div className={cn(column)}>{footer}</div>}
    </div>
  );
}
