"use client";

import { useRef, useState } from "react";
import { CheckCircle } from "lucide-react";
import RichContent from "./RichContent";

/**
 * YouTube / Vimeo embed or a native <video>, then the lesson's notes.
 *
 * Completion is optional and supplied by the route adapter: when
 * `postComplete` is given, the student gets a mark-complete button and a
 * native video completes itself at 90% watched. Both players pass it; the
 * prep-course player leaves it out once the lesson is already complete.
 */
export default function VideoLesson({
  lesson, onInternalLesson, postComplete, onComplete,
}: {
  lesson: any;
  onInternalLesson: (lessonId: string) => void;
  postComplete?: (watchSeconds: number) => Promise<unknown>;
  onComplete?: () => void;
}) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const [completed, setCompleted] = useState(false);

  async function markComplete() {
    if (!postComplete) return;
    await postComplete(Math.round(videoRef.current?.currentTime ?? 0));
    setCompleted(true);
    onComplete?.();
  }

  function handleTimeUpdate() {
    if (!postComplete || !videoRef.current || completed) return;
    // TODO(player): this can fire several POSTs while the first is still in
    // flight (timeupdate runs ~4x/s). Kept as-is in the player merge so the
    // API calls stay identical; guard with an in-flight ref separately.
    const pct = videoRef.current.currentTime / videoRef.current.duration;
    if (pct >= 0.9) markComplete();
  }

  const isYouTube = lesson.video_url?.includes("youtube.com") || lesson.video_url?.includes("youtu.be");
  const isVimeo = lesson.video_url?.includes("vimeo.com");

  const notes = lesson.content_body ? (
    <RichContent
      body={lesson.content_body}
      htmlClassName="prose prose-slate prose-sm max-w-none pt-2"
      textClassName="text-slate-700 text-sm leading-relaxed whitespace-pre-wrap pt-2"
      onInternalLesson={onInternalLesson}
    />
  ) : null;

  if (isYouTube || isVimeo) {
    const ytId = isYouTube
      ? (lesson.video_url?.split("v=")[1]?.split("&")[0] ?? lesson.video_url?.split("/").pop())
      : null;
    const embedUrl = isYouTube
      ? `https://www.youtube.com/embed/${ytId}?rel=0`
      : `https://player.vimeo.com/video/${lesson.video_url?.split("/").pop()}`;

    return (
      <div className="space-y-4">
        <div className="aspect-video rounded-xl overflow-hidden bg-black shadow-lg">
          <iframe src={embedUrl} className="w-full h-full" allowFullScreen title={lesson.title} />
        </div>
        {notes}
        {postComplete && (
          <button onClick={markComplete} className="btn-primary w-full justify-center">
            <CheckCircle size={16} /> Mark as Completed
          </button>
        )}
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {lesson.video_url ? (
        <div className="aspect-video rounded-xl overflow-hidden bg-black shadow-lg">
          <video
            ref={videoRef}
            src={lesson.video_url}
            controls
            className="w-full h-full"
            onTimeUpdate={handleTimeUpdate}
          />
        </div>
      ) : (
        <div className="aspect-video rounded-xl bg-slate-100 flex items-center justify-center text-slate-400 text-sm">
          Video URL not configured
        </div>
      )}
      {notes}
      {postComplete && !completed && (
        <button onClick={markComplete} className="btn-outline w-full justify-center">
          <CheckCircle size={16} /> Mark as Watched
        </button>
      )}
    </div>
  );
}
