import { Download } from "lucide-react";

/** A lesson's attached resources (links/files), shown under its content. */
export default function ResourceList({ resources }: { resources: any[] | null | undefined }) {
  if (!resources?.length) return null;
  return (
    <div className="rounded-xl border border-slate-100 p-4">
      <p className="text-sm font-semibold text-navy-800 mb-3">Resources</p>
      <div className="space-y-2">
        {resources.map((r: any) => (
          <a
            key={r.id}
            href={r.url}
            target="_blank"
            rel="noreferrer"
            className="flex items-center gap-2 text-sm text-navy-600 hover:text-navy-800"
          >
            <Download size={13} /> {r.title}
          </a>
        ))}
      </div>
    </div>
  );
}
