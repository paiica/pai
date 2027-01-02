import { pageMetadata } from "@/lib/seo";
import { getTranslations } from "next-intl/server";
import Navbar from "@/components/layout/Navbar";
import Footer from "@/components/layout/Footer";
import Breadcrumbs from "@/components/layout/Breadcrumbs";
import PrivacyRequestForm from "@/components/sections/PrivacyRequestForm";
import Link from "@/components/LocaleLink";

export const metadata = pageMetadata({
  title: "Privacy Request | PAII",
  description: "Submit a data subject rights request — access, correction, deletion, portability, or opt out of marketing email.",
});

export default async function PrivacyRequestPage() {
  const tc = await getTranslations("Common");
  const breadcrumb = [{ label: tc("home"), href: "/" }, { label: "Privacy Request" }];

  return (
    <>
      <Navbar />
      <main id="main-content" tabIndex={-1} className="bg-white" style={{ paddingTop: "calc(var(--header-height, 88px) + 48px)" }}>
        <div className="container-md pb-20">
          <Breadcrumbs items={breadcrumb} variant="light" />
          <h1 className="text-4xl font-display font-black text-ink-900 mb-3">Privacy Request</h1>
          <p className="text-ink-900 text-sm mb-10 max-w-xl">
            Use this form to exercise your privacy rights — access, correction, deletion, portability, or opting out of
            marketing email. We acknowledge every request within 5 business days and resolve it within 30 days. See our{" "}
            <Link href="/privacy" className="underline font-semibold">Privacy Policy</Link> for details.
          </p>
          <PrivacyRequestForm />
        </div>
      </main>
      <Footer />
    </>
  );
}
