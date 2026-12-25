import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // The shared @paii/ui package ships TypeScript source.
  transpilePackages: ["@paii/ui"],
  images: {
    remotePatterns: [
      { protocol: "https", hostname: "**" },
    ],
  },
  typescript: { ignoreBuildErrors: true },
  eslint: { ignoreDuringBuilds: true },
};

export default nextConfig;
