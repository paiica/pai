import type { Metadata } from "next";
import { getLocale } from "next-intl/server";
import { pageMetadata } from "@/lib/seo";
import Navbar from "@/components/layout/Navbar";
import Footer from "@/components/layout/Footer";
import VerifyMembershipForm from "./VerifyMembershipForm";
import Breadcrumbs from "@/components/layout/Breadcrumbs";

export async function generateMetadata(): Promise<Metadata> {
  const title = "Verify a PAII Membership";
  const description = "Verify the authenticity and current status of a PAII membership credential.";
  return pageMetadata({
    title,
    description,
    path: "/verify-membership",
    locale: await getLocale(),
  });
}

export default async function VerifyMembershipPage({
  searchParams,
}: {
  searchParams: Promise<{ id?: string }>;
}) {
  const { id } = await searchParams;
  const breadcrumb = [{ label: "Home", href: "/" }, { label: "Verify Membership" }];

  return (
    <>
      <Navbar />
      <main id="main-content" tabIndex={-1}>
        <section className="pb-24 bg-hero-dark relative overflow-hidden" style={{ paddingTop: "calc(var(--header-height, 88px) + 48px)" }}>
          <div className="container-lg relative text-center">
            <Breadcrumbs items={breadcrumb} />
            <span className="badge-dark mb-5">Verification</span>
            <h1 className="text-4xl sm:text-5xl font-display font-black text-white mb-5">Verify a PAII Membership</h1>
            <p className="text-lg text-white max-w-xl mx-auto">
              Confirm the authenticity and current status of any PAII membership credential using its Membership ID or QR code.
            </p>
          </div>
        </section>

        <section className="section-padding bg-white">
          <div className="max-w-xl mx-auto px-4">
            <VerifyMembershipForm initialId={id || ""} />
          </div>
        </section>
      </main>
      <Footer />
    </>
  );
}
