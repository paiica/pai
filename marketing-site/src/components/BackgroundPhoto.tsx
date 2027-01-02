import type { CSSProperties } from "react";
import { getImageProps } from "next/image";
import { canOptimize } from "@/lib/images";

// A photo that fills its (positioned) parent, resized to the visitor's screen.
// Phones can have their own picture, focal point and zoom; each falls back to
// the desktop one.
export default function BackgroundPhoto({
  src, srcMobile, position, positionMobile, zoom, zoomMobile, priority = false,
}: {
  src: string; srcMobile?: string; position?: string; positionMobile?: string;
  zoom?: number; zoomMobile?: number; priority?: boolean;
}) {
  const props = (s: string) => getImageProps({ src: s, alt: "", fill: true, sizes: "100vw", unoptimized: !canOptimize(s) }).props;
  const desktop = props(src);
  const mobile = props(srcMobile || src);
  const separate = !!srcMobile && srcMobile !== src;

  const style = {
    "--pos": position || "50% 50%",
    "--pos-m": positionMobile || position || "50% 50%",
    "--zoom": (zoom ?? 100) / 100,
    "--zoom-m": (zoomMobile ?? zoom ?? 100) / 100,
  } as CSSProperties;

  return (
    <>
      {priority && (
        <link rel="preload" as="image" href={desktop.src} imageSrcSet={desktop.srcSet} imageSizes="100vw" media={separate ? "(min-width: 640px)" : undefined} fetchPriority="high" />
      )}
      {priority && separate && (
        <link rel="preload" as="image" href={mobile.src} imageSrcSet={mobile.srcSet} imageSizes="100vw" media="(max-width: 639px)" fetchPriority="high" />
      )}
      <picture>
        {separate && <source media="(max-width: 639px)" srcSet={mobile.srcSet ?? mobile.src} sizes="100vw" />}
        <img
          src={desktop.src}
          srcSet={desktop.srcSet}
          sizes="100vw"
          alt=""
          decoding="async"
          loading={priority ? "eager" : "lazy"}
          style={style}
          className="absolute inset-0 h-full w-full object-cover [object-position:var(--pos-m)] [transform-origin:var(--pos-m)] [transform:scale(var(--zoom-m))] sm:[object-position:var(--pos)] sm:[transform-origin:var(--pos)] sm:[transform:scale(var(--zoom))]"
        />
      </picture>
    </>
  );
}
