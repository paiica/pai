import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  reactStrictMode: true,
  // The shared workspace packages ship TypeScript source.
  transpilePackages: ["@paii/course-builder", "@paii/ui"],
};

export default nextConfig;
