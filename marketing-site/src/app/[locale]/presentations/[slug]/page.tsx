import type { Metadata } from "next";
import { getLocale } from "next-intl/server";
import { pageMetadata } from "@/lib/seo";
import Link from "@/components/LocaleLink";
import { notFound } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { PRESENTATIONS, getPresentation } from "../data";

export function generateStaticParams() {
  return PRESENTATIONS.map((p) => ({ slug: p.slug }));
}

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }): Promise<Metadata> {
  const { slug } = await params;
  const presentation = getPresentation(slug);
  if (!presentation) return { title: "Not Found" };
  return pageMetadata({
    title: presentation.title,
    description: presentation.description,
    path: `/presentations/${slug}`,
    locale: await getLocale(),
  });
}

export default async function PresentationPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const presentation = getPresentation(slug);
  if (!presentation) notFound();

  return (
    <div className="fixed inset-0 bg-ink-900">
      <h1 className="sr-only">{presentation.title}</h1>
      <Link
        href="/presentations"
        className="absolute top-4 left-4 z-10 inline-flex items-center gap-1.5 px-3.5 py-2 rounded-full bg-white/95 text-ink-900 text-xs font-semibold shadow hover:bg-white transition-colors"
      >
        <ArrowLeft size={13} className="rtl:-scale-x-100" /> All Presentations
      </Link>
      <iframe
        src={`/presentations/${presentation.file}`}
        title={presentation.title}
        className="w-full h-full border-0"
      />
    </div>
  );
}
