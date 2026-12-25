import type { NextConfig } from "next";
import path from "path";
import createNextIntlPlugin from "next-intl/plugin";

const withNextIntl = createNextIntlPlugin("./src/i18n/request.ts");

const nextConfig: NextConfig = {
  // Required for the Dockerfile's production stage, which copies .next/standalone
  output: "standalone",
  outputFileTracingRoot: path.join(__dirname, "../../.."),
  images: {
    remotePatterns: [
      { protocol: "https", hostname: "**.paii.ca" },
      { protocol: "https", hostname: "**.amazonaws.com" },
    ],
  },
  // Course purchase pages moved out of "Online Tools" to /courses/:slug.
  // The old URL keeps working (bookmarks, emails, and the marketing site's
  // "Get Started" links still point at /tools/course/:slug).
  async redirects() {
    return [
      { source: "/tools/course/:slug", destination: "/courses/:slug", permanent: true },
    ];
  },
  async rewrites() {
    return [
      {
        source: "/api/:path*",
        destination: `${process.env.NEXT_PUBLIC_API_URL || "http://localhost:4000/api/v1"}/:path*`,
      },
    ];
  },
};

export default withNextIntl(nextConfig);
