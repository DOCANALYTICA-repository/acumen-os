import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  experimental: {
    // uploads are capped at 4 MB per file; Vercel rejects request bodies over ~4.5 MB
    serverActions: { bodySizeLimit: "5mb" },
  },
  // Baseline security headers on every response.
  async headers() {
    return [
      {
        source: "/:path*",
        headers: [
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
          // No other site may frame Acumen (stops click-jacking the login and admin pages).
          { key: "Content-Security-Policy", value: "frame-ancestors 'self'" },
          { key: "X-Frame-Options", value: "SAMEORIGIN" },
          { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=(), payment=()" },
        ],
      },
    ];
  },
};

export default nextConfig;
