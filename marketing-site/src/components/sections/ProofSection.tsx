import Image from "next/image";
import { getLocale, getTranslations } from "next-intl/server";
import { ArrowRight, BadgeCheck, FileBadge, Landmark, ScanSearch } from "lucide-react";
import Link from "@/components/LocaleLink";
import CertEmblem from "@/components/CertEmblem";
import { getRoster, initialsFor } from "@/data/leadership";
import { canOptimize } from "@/lib/images";

// What a graduate ends up with, shown rather than claimed: a sample
// certificate and badge, the public check, and the people on the advisory
// board. Everything here exists on the site; there are no usage numbers.
export default async function ProofSection({ cmsContent = {} }: { cmsContent?: Record<string, any> }) {
  const locale = await getLocale();
  const t = await getTranslations("ProofSection");
  const board = (await getRoster(locale)).filter((m) => m.section === "advisory_board" && m.name?.trim()).slice(0, 4);

  const items = [
    { Icon: FileBadge, title: t("certTitle"), desc: t("certDesc") },
    { Icon: BadgeCheck, title: t("badgeTitle"), desc: t("badgeDesc") },
    { Icon: ScanSearch, title: t("verifyTitle"), desc: t("verifyDesc"), href: "/verify", link: t("verifyLink") },
    { Icon: Landmark, title: t("standardsTitle"), desc: t("standardsDesc"), href: "/accreditation", link: t("standardsLink") },
  ];

  return (
    <section className="section-padding bg-white">
      <div className="max-w-[1400px] mx-auto px-4 sm:px-6 lg:px-10">
        <div className="grid grid-cols-1 items-center gap-12 lg:grid-cols-2 lg:gap-16">
          <div role="img" aria-label={t("sampleAlt")} dir="ltr" className="relative mx-auto w-full max-w-xl pb-8 pe-4 sm:pe-8">
            <SampleCertificate />
            <CertEmblem acronym="CAIP" level="advanced" title="" className="absolute bottom-0 right-0 h-24 w-24 drop-shadow-xl sm:h-32 sm:w-32" />
          </div>

          <div>
            <span className="badge-teal mb-4">{cmsContent.badge || t("defaultBadge")}</span>
            <h2 className="section-title mb-4">
              {cmsContent.title || t("defaultTitle")}{" "}
              <span className="text-gradient-light">{cmsContent.title_highlight || t("defaultTitleHighlight")}</span>
            </h2>
            <p className="mb-8 max-w-xl leading-relaxed text-ink-900/70">{cmsContent.description || t("defaultDescription")}</p>
            <ul className="grid grid-cols-1 gap-x-8 gap-y-6 sm:grid-cols-2">
              {items.map(({ Icon, title, desc, href, link }) => (
                <li key={title}>
                  <Icon size={22} strokeWidth={1.75} aria-hidden="true" className="mb-2 text-teal-700" />
                  <h3 className="font-display text-base font-bold text-ink-900">{title}</h3>
                  <p className="mt-1 text-sm leading-relaxed text-ink-900/70">{desc}</p>
                  {href && (
                    <Link href={href} className="mt-1.5 inline-flex min-h-[32px] items-center gap-1.5 text-sm font-semibold text-teal-700 hover:text-teal-800">
                      {link} <ArrowRight size={14} aria-hidden="true" className="rtl:-scale-x-100" />
                    </Link>
                  )}
                </li>
              ))}
            </ul>
          </div>
        </div>

        {board.length > 0 && (
          <div className="mt-12 border-t border-sand-300 pt-8">
            <div className="mb-6 flex flex-wrap items-baseline justify-between gap-x-6 gap-y-2">
              <h3 className="font-display text-xl font-bold text-ink-900">{t("boardHeading")}</h3>
              <Link href="/advisory-board" className="inline-flex min-h-[32px] items-center gap-1.5 text-sm font-semibold text-teal-700 hover:text-teal-800">
                {t("boardLink")} <ArrowRight size={14} aria-hidden="true" className="rtl:-scale-x-100" />
              </Link>
            </div>
            <ul className="grid grid-cols-1 gap-6 sm:grid-cols-2 lg:grid-cols-4">
              {board.map((m) => (
                <li key={m.name} className="flex items-center gap-4">
                  {m.image_url ? (
                    <Image src={m.image_url} alt="" width={56} height={56} unoptimized={!canOptimize(m.image_url)} className="h-14 w-14 flex-shrink-0 rounded-full object-cover object-top" />
                  ) : (
                    <span aria-hidden="true" className="flex h-14 w-14 flex-shrink-0 items-center justify-center rounded-full bg-teal-700 font-bold text-white">{initialsFor(m.name)}</span>
                  )}
                  <div className="min-w-0">
                    <p className="font-semibold text-ink-900"><bdi>{m.name}</bdi></p>
                    <p className="line-clamp-2 text-sm text-ink-900/70">{m.title}</p>
                  </div>
                </li>
              ))}
            </ul>
          </div>
        )}
      </div>
    </section>
  );
}

// Certificates are issued in English, so the sample is too. The name and the
// number are placeholders, and it is marked as a sample.
function SampleCertificate() {
  return (
    <div className="relative aspect-[1.414] w-full overflow-hidden rounded-lg border border-sand-300 bg-white p-3 shadow-xl sm:p-4">
      <div className="relative flex h-full flex-col items-center justify-between border-2 border-teal-700 px-4 py-4 text-center sm:px-8 sm:py-7">
        <span className="absolute right-3 top-3 rounded bg-ink-900 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider text-white">Sample</span>
        <Image src="/paii.logo.png" alt="" width={150} height={50} className="h-8 w-auto object-contain sm:h-11" />
        <div>
          <p className="text-[11px] text-ink-900/70 sm:text-sm">This certifies that</p>
          <p className="my-1 font-display text-xl font-semibold text-ink-900 sm:my-2 sm:text-3xl">Your Name</p>
          <p className="text-[11px] text-ink-900/70 sm:text-sm">has met all requirements for the designation</p>
          <p className="mt-1 font-display text-sm font-bold text-teal-700 sm:mt-2 sm:text-xl">Certified AI Professional (CAIP)</p>
        </div>
        <p className="font-mono text-[9px] text-ink-900/70 sm:text-xs">ID 0000-0000 · Verify at paii.ca/verify</p>
      </div>
    </div>
  );
}
