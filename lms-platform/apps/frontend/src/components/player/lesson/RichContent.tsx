"use client";

import { addTargetBlankToLinks, handleInternalLessonClick, handleSublessonClick } from "@/lib/utils";
import { sanitizeHtml } from "@/lib/sanitize-html";

export function isHTML(text: string | null | undefined) {
  return (text ?? "").trim().startsWith("<");
}

/**
 * Lesson body text: authored HTML (sanitized, external links opened in a
 * new tab, in-app lesson links and Sublesson links intercepted) or plain
 * text with its line breaks kept.
 */
export default function RichContent({
  body, htmlClassName, textClassName, onInternalLesson, onSublesson, contentRef,
}: {
  body: string;
  htmlClassName: string;
  textClassName: string;
  /** Navigate to another lesson in the same enrollment. */
  onInternalLesson?: (lessonId: string) => void;
  /** Open a Sublesson in the overlay. */
  onSublesson?: (sublessonId: string) => void;
  contentRef?: React.Ref<HTMLDivElement>;
}) {
  if (!isHTML(body)) {
    return <p className={textClassName}>{body}</p>;
  }
  // `relative` makes this box the positioning reference for the hidden
  // checkbox/radio inside imported expand sections, flip cards, tabs and
  // knowledge checks (they're position:absolute). Without it they're placed
  // against a layer outside the player's scrolling area, and clicking their
  // label scrolls the whole (overflow-hidden) player frame to reach them —
  // the lesson appears to vanish.
  return (
    <div
      ref={contentRef}
      className={`relative ${htmlClassName}`}
      onClick={(e) => {
        if (onSublesson) handleSublessonClick(e, onSublesson);
        if (onInternalLesson) handleInternalLessonClick(e, onInternalLesson);
      }}
      dangerouslySetInnerHTML={{ __html: sanitizeHtml(addTargetBlankToLinks(body)) }}
    />
  );
}
