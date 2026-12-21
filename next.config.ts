import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Ships a native module that cannot be bundled
  serverExternalPackages: ["pdf-parse", "@napi-rs/canvas"],
};

export default nextConfig;
