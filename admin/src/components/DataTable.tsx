import { cn } from "@/lib/utils";

export interface DataTableColumn<T> {
  key: string;
  header: React.ReactNode;
  render: (row: T) => React.ReactNode;
  align?: "left" | "right" | "center";
  className?: string;
  headerClassName?: string;
}

interface DataTableProps<T> {
  columns: DataTableColumn<T>[];
  rows: T[];
  rowKey: (row: T) => string;
  loading?: boolean;
  loadingRows?: number;
  emptyIcon?: React.ComponentType<{ size?: number; className?: string }>;
  emptyTitle?: string;
  emptyDescription?: string;
  rowClassName?: (row: T) => string;
  // Skip the table's own `.card` wrapper — for pages that already wrap a
  // header (e.g. a result count) and a pagination footer in their own
  // `.card` and just need the `<table>` itself to go in the middle.
  bare?: boolean;
}

// Generic table shell for the admin app's list pages — a column-config API
// over the same `card` / `table` / `divide-y` markup every list page was
// already hand-rolling, so new list pages don't drift in loading/empty-state
// behavior from the existing ones one at a time.
export function DataTable<T>({
  columns, rows, rowKey, loading, loadingRows = 5,
  emptyIcon: EmptyIcon, emptyTitle = "No results", emptyDescription, rowClassName, bare,
}: DataTableProps<T>) {
  if (loading) {
    const skeleton = (
      <div className="divide-y divide-slate-100">
        {Array.from({ length: loadingRows }).map((_, i) => (
          <div key={i} className="h-14 animate-pulse bg-slate-50" />
        ))}
      </div>
    );
    return bare ? skeleton : <div className="card overflow-hidden">{skeleton}</div>;
  }

  if (rows.length === 0) {
    const empty = (
      <div className={bare ? "p-12 text-center" : "card p-12 text-center"}>
        {EmptyIcon && <EmptyIcon size={32} className="text-slate-200 mx-auto mb-3" />}
        <p className="font-semibold text-slate-500">{emptyTitle}</p>
        {emptyDescription && <p className="text-slate-400 text-sm mt-1">{emptyDescription}</p>}
      </div>
    );
    return empty;
  }

  const table = (
    <div className={bare ? "overflow-x-auto" : "card overflow-hidden overflow-x-auto"}>
      <table className="w-full text-sm">
        <thead>
          <tr className="bg-slate-50 border-b border-slate-100">
            {columns.map((col) => (
              <th
                key={col.key}
                className={cn(
                  "px-4 py-3 text-xs font-semibold text-slate-500 uppercase",
                  col.align === "right" ? "text-right" : col.align === "center" ? "text-center" : "text-left",
                  col.headerClassName,
                )}
              >
                {col.header}
              </th>
            ))}
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-100">
          {rows.map((row) => (
            <tr key={rowKey(row)} className={cn("hover:bg-slate-50 transition-colors", rowClassName?.(row))}>
              {columns.map((col) => (
                <td
                  key={col.key}
                  className={cn(
                    "px-4 py-3",
                    col.align === "right" ? "text-right" : col.align === "center" ? "text-center" : "",
                    col.className,
                  )}
                >
                  {col.render(row)}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
  return table;
}
