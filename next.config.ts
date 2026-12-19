import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  output: "standalone",
  typedRoutes: false,
  serverExternalPackages: ["pg-boss", "@prisma/client"],
};

export default nextConfig;
