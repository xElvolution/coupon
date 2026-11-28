import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Hide the Next.js N badge on local desk screenshots.
  devIndicators: false,
  // No generated agent rule files in the repo.
  agentRules: false,
  // Lets a second local build (for example against a local validator) live beside the main one.
  distDir: process.env.NEXT_DIST_DIR || ".next",
  // Anchor's browser build references node fs behind a server-only branch.
  turbopack: { resolveAlias: { fs: { browser: "./src/lib/shims/empty.js" } } },
  // Keeps the hosting preview toolbar off the trading screens.
  async headers() {
    return [{ source: "/:path*", headers: [{ key: "x-vercel-skip-toolbar", value: "1" }] }];
  },
  webpack: (config, { isServer }) => {
    if (!isServer) config.resolve.fallback = { ...(config.resolve.fallback ?? {}), fs: false };
    return config;
  },
};

export default nextConfig;
