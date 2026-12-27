import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // The SDK is consumed from source in this repo, so it is transpiled with the app.
  transpilePackages: ["@bitlakelab/dedup-sdk"],
  experimental: {
    serverActions: {
      // Uploads do NOT go through a server action — they stream to a route handler —
      // but the metadata forms still post here, and the default 1 MB is tight.
      bodySizeLimit: "4mb",
    },
  },
};

export default nextConfig;
