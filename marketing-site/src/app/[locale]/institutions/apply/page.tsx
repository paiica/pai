import { pageMetadata } from "@/lib/seo";
import { getTranslations } from "next-intl/server";
import Link from "@/components/LocaleLink";
import Navbar from "@/components/layout/Navbar";
import Footer from "@/components/layout/Footer";
import { ChevronRight } from "lucide-react";
import ApplyForm from "./ApplyForm";

export const metadata = pageMetadata({
  title: "Apply for Academic Partnerships | Professional Artificial Intelligence Institute",
  description: "Apply for a PAII Academic Partnership — bring AI curriculum integration, professional certifications, faculty development, and research collaboration to your institution.",
});

export default async function InstitutionApplyPage() {
  const tc = await getTranslations("Common");

  return (
    <>
      <Navbar />
      <main id="main-content" tabIndex={-1}>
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
              <ChevronRight size={12} className="rtl:-scale-x-100" />
              <Link href="/institutions" className="hover:text-white transition-colors">Academic Partnerships</Link>
              <ChevronRight size={12} className="rtl:-scale-x-100" />
              <span className="text-white">Apply</span>
            </div>
            <span className="badge-dark mb-5">Academic Partnerships</span>
            <h1 className="text-4xl sm:text-5xl font-display font-black text-white mb-5 leading-tight">
              Become a PAII<br /><span className="text-gradient">Academic Partner</span>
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
