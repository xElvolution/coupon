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
  webpack: (config, { isServer }) => {
    if (!isServer) config.resolve.fallback = { ...(config.resolve.fallback ?? {}), fs: false };
    return config;
  },
  async headers() {
    const html = [
      { key: "Cache-Control", value: "private, no-cache, no-store, must-revalidate" },
      { key: "CDN-Cache-Control", value: "no-store" },
      { key: "Vercel-CDN-Cache-Control", value: "no-store" },
    ];
    // Applied to every response. The CSP here only carries the directives that cannot break a
    // third party script (wallet iframes, Privy, RPCs, Pyth and chart feeds all stay allowed):
    // no framing of COUPON by other sites (clickjacking a signing flow), no plugins, no <base>
    // hijack, forms only post to COUPON.
    const security = [
      { key: "Content-Security-Policy", value: "frame-ancestors 'none'; object-src 'none'; base-uri 'self'; form-action 'self'" },
      { key: "X-Frame-Options", value: "DENY" },
      { key: "X-Content-Type-Options", value: "nosniff" },
      { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
      { key: "Strict-Transport-Security", value: "max-age=63072000; includeSubDomains" },
      { key: "Permissions-Policy", value: "camera=(self), microphone=(), geolocation=(), payment=(), usb=(), browsing-topics=()" },
      { key: "Cross-Origin-Opener-Policy", value: "same-origin-allow-popups" },
    ];
    return [
      { source: "/:path*", headers: security },
      { source: "/", headers: html },
      { source: "/app/:path*", headers: html },
      { source: "/legal/:path*", headers: html },
    ];
  },
  async redirects() {
    return [
      { source: "/app/referral", destination: "/app/referrals", permanent: true },
      { source: "/app/replay", destination: "/app/markets", permanent: true },
      { source: "/app/pricing", destination: "/app/markets", permanent: true },
      { source: "/app/guard", destination: "/app/perps", permanent: true },
      { source: "/referrals", destination: "/app/referrals", permanent: true },
      { source: "/invite", destination: "/app/referrals", permanent: true },
    ];
  },
};

export default nextConfig;
