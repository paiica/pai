"use client";

import { useEffect, useRef } from "react";
import { enhanceSortingExercises, enableImageLightbox } from "@/lib/interactive-content";
import TableOfContents from "@/components/TableOfContents";
import RichContent, { isHTML } from "./RichContent";

/**
 * A reading lesson's body: table of contents, interactive sorting
 * exercises and image lightbox for authored HTML; plain text otherwise.
 */
export default function ReadingContent({
  body, onInternalLesson, onSublesson,
}: {
  body: string | null | undefined;
  onInternalLesson: (lessonId: string) => void;
  onSublesson: (sublessonId: string) => void;
}) {
  const contentRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!contentRef.current) return;
    const cleanupSorting = enhanceSortingExercises(contentRef.current);
    const cleanupLightbox = enableImageLightbox(contentRef.current);
    return () => { cleanupSorting(); cleanupLightbox(); };
  }, [body]);

  if (!body) {
    return (
      <div className="p-8 bg-slate-50 rounded-xl text-slate-500 text-sm text-center">
        Content not available.
      </div>
    );
  }

  return (
    <>
      {isHTML(body) && <TableOfContents containerRef={contentRef} contentKey={body} />}
      <RichContent
        body={body}
        contentRef={contentRef}
        htmlClassName="prose prose-slate prose-lg max-w-none"
        textClassName="text-slate-700 leading-relaxed whitespace-pre-wrap"
        onInternalLesson={onInternalLesson}
        onSublesson={onSublesson}
      />
    </>
  );
}
