import type { Metadata, Viewport } from "next";

export const metadata: Metadata = {
  title: "Field service",
  manifest: "/tech.webmanifest",
  appleWebApp: { capable: true, title: "Sumesh Tech", statusBarStyle: "black-translucent" },
};
export const viewport: Viewport = { width: "device-width", initialScale: 1, viewportFit: "cover" };

/** The technician PWA has its own phone-first layout (no office shell). */
export default function TechLayout({ children }: { children: React.ReactNode }) {
  return children;
}
