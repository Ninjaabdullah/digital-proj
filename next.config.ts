import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  serverExternalPackages: ["serialport"],
  allowedDevOrigins: ['127.0.0.1', '100.102.127.48']
};

export default nextConfig;
