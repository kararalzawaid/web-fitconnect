import type { NextConfig } from "next";

const config: NextConfig = {
  agentRules: false,
  devIndicators: false,
  ...(process.env.FITCONNECT_E2E === "1" ? { distDir: ".next/e2e" } : {}),
  experimental: { agentUpgrade: false },
};

export default config;
