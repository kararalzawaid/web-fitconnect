import type { NextConfig } from "next";

const config: NextConfig = {
  agentRules: false,
  devIndicators: false,
  logging: { incomingRequests: { ignore: [/^\/api\/assessment-runs\/[^/]+\/exercise-video\//] } },
  ...(process.env.FITCONNECT_E2E === "1" ? { distDir: ".next/e2e" } : {}),
  experimental: { agentUpgrade: false },
  redirects() {
    const defaultOrigin = "http://127.0.0.1:3000";
    if (process.env.NODE_ENV !== "development" ||
      (process.env.FITCONNECT_WEB_ORIGIN ?? defaultOrigin) !== defaultOrigin) return [];

    return [{
      source: "/assessments/:path*",
      has: [{ type: "host", value: "localhost" }],
      destination: `${defaultOrigin}/assessments/:path*`,
      permanent: false,
    }];
  },
};

export default config;
