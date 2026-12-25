import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  reactStrictMode: true,
  // The shared builder package ships TypeScript source.
  transpilePackages: ["@paii/course-builder"],
};

export default nextConfig;
