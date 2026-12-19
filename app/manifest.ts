import type { MetadataRoute } from "next";

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "Sumesh ERP",
    short_name: "Sumesh",
    description: "Sumesh Petroleum ERP + CRM",
    start_url: "/today",
    display: "standalone",
    background_color: "#0E1726",
    theme_color: "#0E1726",
    icons: [{ src: "/icons/icon.svg", sizes: "any", type: "image/svg+xml", purpose: "any" }],
  };
}
