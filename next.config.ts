import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // SQLite (sql.js, WebAssembly inlined in one file) is loaded at runtime instead of being bundled.
  serverExternalPackages: ["sql.js"],
  async headers() {
    return [
      {
        source: "/(.*)",
        headers: [
          { key: "X-Frame-Options", value: "DENY" },
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
        ],
      },
    ];
  },
};

export default nextConfig;
