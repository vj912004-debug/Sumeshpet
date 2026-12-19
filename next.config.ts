import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  output: "standalone",
  typedRoutes: false,
  serverExternalPackages: ["pg-boss", "@prisma/client", "exceljs", "@react-pdf/renderer"],
  // Excel imports post files and parsed rows through server actions
  experimental: { serverActions: { bodySizeLimit: "12mb" } },
};

export default nextConfig;
