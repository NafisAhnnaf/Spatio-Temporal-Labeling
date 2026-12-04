import type { NextConfig } from "next";

// The browser calls /backend/* on the frontend origin. Prefer BACKEND_URL;
// when only an absolute NEXT_PUBLIC_API_URL is configured, use that as the
// upstream automatically. This keeps auth cookies first-party.
const PUBLIC_API_URL = process.env.NEXT_PUBLIC_API_URL?.trim();
const BACKEND_URL = (
  process.env.BACKEND_URL?.trim()
  || (PUBLIC_API_URL && /^https?:\/\//i.test(PUBLIC_API_URL) ? PUBLIC_API_URL : "")
).replace(/\/+$/, "");

const nextConfig: NextConfig = {
  async rewrites() {
    if (!BACKEND_URL) return [];
    return [
      {
        source: "/backend/:path*",
        destination: `${BACKEND_URL}/:path*`,
      },
    ];
  },
};

export default nextConfig;
