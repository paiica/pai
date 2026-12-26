import AuthGuard from "@/components/layout/AuthGuard";

// Every lesson player page needs a signed-in student. Without this guard a
// student whose session ended (or who logged out in another tab) saw an
// endless loading spinner, because every request waits on a token that is
// gone. AuthGuard sends them to /login?redirect=<this lesson>, and the
// login page brings them straight back here.
export default function PlayerLayout({ children }: { children: React.ReactNode }) {
  return <AuthGuard>{children}</AuthGuard>;
}
