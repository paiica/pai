import AcademiaSidebar from "@/components/layout/AcademiaSidebar";
import AcademiaTopNav from "@/components/layout/AcademiaTopNav";
import AuthGuard from "@/components/layout/AuthGuard";
import { ConfirmDialogProvider } from "@/components/ConfirmDialog";

export default function DashboardLayout({ children }: { children: React.ReactNode }) {
  return (
    <AuthGuard>
      <ConfirmDialogProvider>
        <div className="flex h-screen overflow-hidden bg-slate-50">
          <AcademiaSidebar />
          <div className="flex-1 min-w-0 flex flex-col overflow-hidden">
            <AcademiaTopNav />
            <main className="flex-1 overflow-y-auto">
              {children}
            </main>
          </div>
        </div>
      </ConfirmDialogProvider>
    </AuthGuard>
  );
}
