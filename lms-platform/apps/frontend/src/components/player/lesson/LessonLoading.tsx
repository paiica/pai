import { Loader2 } from "lucide-react";

export default function LessonLoading() {
  return (
    <div className="flex items-center justify-center h-64">
      <Loader2 size={28} className="animate-spin text-navy-400" />
    </div>
  );
}
