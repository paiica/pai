import type { Metadata } from "next";
import Navbar from "@/components/layout/Navbar";
import Footer from "@/components/layout/Footer";
import JoinForm from "./JoinForm";

export const metadata: Metadata = {
  title: "Join Your Institution's Access Pass | Professional Artificial Intelligence Institute",
  description: "Redeem your institution's Access Pass seat and get free access to PAII courses and certifications.",
  // The URL itself is a live, usable invite token — indexing it would make
  // a controlled, share-with-your-students link publicly discoverable via
  // search, letting a stranger redeem a seat that isn't theirs.
  robots: { index: false, follow: false },
};

export default async function AccessPassJoinPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;

  return (
    <>
      <Navbar />
      <main id="main-content" tabIndex={-1} className="bg-sand-50 min-h-screen flex items-center justify-center py-20" style={{ paddingTop: "calc(var(--header-height, 88px) + 48px)" }}>
        <div className="container-md w-full max-w-md">
          <div className="rounded-2xl border border-sand-300 bg-white p-6 sm:p-8">
            <JoinForm token={token} />
          </div>
        </div>
      </main>
      <Footer />
    </>
  );
}
