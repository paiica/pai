"use client";

import { Download, ExternalLink } from "lucide-react";
import RichContent from "./RichContent";

/**
 * A file to download and/or an external resource to open. `onOpen` is the
 * route adapter's completion hook (certifications record completion when
 * the student opens the resource; prep courses don't pass it).
 */
export default function DownloadLesson({ lesson, onOpen }: { lesson: any; onOpen?: () => void }) {
  return (
    <div className="space-y-5">
      {lesson.content_body && (
        <RichContent
          body={lesson.content_body}
          htmlClassName="p-5 bg-slate-50 rounded-xl prose prose-slate prose-sm max-w-none"
          textClassName="p-5 bg-slate-50 rounded-xl text-sm text-slate-700 leading-relaxed whitespace-pre-wrap"
        />
      )}
      <div className="flex justify-center flex-wrap gap-3">
        {lesson.download_url && (
          <a
            href={lesson.download_url}
            target="_blank"
            rel="noreferrer"
            onClick={() => onOpen?.()}
            className="btn-primary inline-flex items-center gap-2"
          >
            <Download size={16} /> Download File
          </a>
        )}
        {lesson.external_url && (
          <a
            href={lesson.external_url}
            target="_blank"
            rel="noreferrer"
            onClick={() => onOpen?.()}
            className={lesson.download_url ? "btn-outline inline-flex items-center gap-2" : "btn-primary inline-flex items-center gap-2"}
          >
            <ExternalLink size={16} /> Open Resource
          </a>
        )}
        {!lesson.download_url && !lesson.external_url && (
          <p className="text-slate-400 text-sm">No resource URL configured.</p>
        )}
      </div>
    </div>
  );
}
