import type { NextConfig } from "next";

// Baseline security headers. A strict CSP with nonces is added in M1 together with authentication.
const securityHeaders = [
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "X-Frame-Options", value: "DENY" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=()" },
];

const nextConfig: NextConfig = {
  reactStrictMode: true,
  transpilePackages: ["@finance-desk/db", "@finance-desk/engine", "@finance-desk/reports", "@finance-desk/assistant"],
  serverExternalPackages: ["@electric-sql/pglite", "pg"],
  poweredByHeader: false,
  devIndicators: false, // no floating "N" badge over the pages
  // KID uploads: 10 MB file limit enforced in the action; a little headroom for the multipart envelope.
  experimental: { serverActions: { bodySizeLimit: "11mb" }, proxyClientMaxBodySize: "11mb" },
  async headers() {
    return [{ source: "/(.*)", headers: securityHeaders }];
  },
};
export default nextConfig;
