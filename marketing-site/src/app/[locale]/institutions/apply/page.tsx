import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import Link from "next/link";
import Navbar from "@/components/layout/Navbar";
import Footer from "@/components/layout/Footer";
import { ChevronRight } from "lucide-react";
import ApplyForm from "./ApplyForm";

export const metadata: Metadata = {
  title: "Apply for Academic Cloud | Professional Artificial Intelligence Institute",
  description: "Apply to bring your university or college to PAII's Academic Cloud — give your students free access to PAII's courses and certifications under your own brand.",
};

export default async function InstitutionApplyPage() {
  const tc = await getTranslations("Common");

  return (
    <>
      <Navbar />
      <main>
        <section className="pb-16 bg-hero-dark relative overflow-hidden" style={{ paddingTop: "calc(var(--header-height, 88px) + 48px)" }}>
          <div
            className="absolute inset-0 opacity-[0.05]"
            style={{
              backgroundImage: "radial-gradient(circle at 1px 1px, rgba(201,145,58,0.9) 1px, transparent 0)",
              backgroundSize: "48px 48px",
            }}
          />
          <div className="container-lg relative">
            <div className="flex items-center gap-2 text-white/60 text-xs font-semibold mb-5">
              <Link href="/" className="hover:text-white transition-colors">{tc("home")}</Link>
              <ChevronRight size={12} />
              <Link href="/institutions" className="hover:text-white transition-colors">Academic Cloud</Link>
              <ChevronRight size={12} />
              <span className="text-white">Apply</span>
            </div>
            <span className="badge-dark mb-5">Academic Cloud</span>
            <h1 className="text-4xl sm:text-5xl font-display font-black text-white mb-5 leading-tight">
              Apply for Academic Cloud<br /><span className="text-gradient">with PAII</span>
            </h1>
            <p className="text-lg text-white/80 max-w-xl">
              Tell us about your institution. Our team reviews every application and follows up by email — nothing goes live until then.
            </p>
          </div>
        </section>

        <section className="section-padding bg-white">
          <div className="container-lg max-w-3xl mx-auto">
            <ApplyForm />
          </div>
        </section>
      </main>
      <Footer />
    </>
  );
}
