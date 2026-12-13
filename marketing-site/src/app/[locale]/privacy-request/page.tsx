import type { Metadata } from "next";
import Navbar from "@/components/layout/Navbar";
import Footer from "@/components/layout/Footer";
import PrivacyRequestForm from "@/components/sections/PrivacyRequestForm";

export const metadata: Metadata = {
  title: "Privacy Request | PAII",
  description: "Submit a data subject rights request — access, correction, deletion, portability, or opt out of marketing email.",
};

export default function PrivacyRequestPage() {
  return (
    <>
      <Navbar />
      <main className="bg-white" style={{ paddingTop: "calc(var(--header-height, 88px) + 48px)" }}>
        <div className="container-md pb-20">
          <h1 className="text-4xl font-display font-black text-ink-900 mb-3">Privacy Request</h1>
          <p className="text-ink-900 text-sm mb-10 max-w-xl">
            Use this form to exercise your privacy rights — access, correction, deletion, portability, or opting out of
            marketing email. We acknowledge every request within 5 business days and resolve it within 30 days. See our{" "}
            <a href="/privacy" className="underline font-semibold">Privacy Policy</a> for details.
          </p>
          <PrivacyRequestForm />
        </div>
      </main>
      <Footer />
    </>
  );
}
