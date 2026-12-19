import type { Metadata, Viewport } from "next";
import "@fontsource-variable/inter";
import "@fontsource-variable/jetbrains-mono";
import "./globals.css";
import { Providers } from "@/components/theme/providers";
import { getCurrentUser } from "@/server/session";

export const metadata: Metadata = {
  title: { default: "Sumesh ERP", template: "%s · Sumesh ERP" },
  description: "ERP + CRM for Sumesh Petroleum Pvt Ltd — manufacturing, service and rental.",
  applicationName: "Sumesh ERP",
  appleWebApp: { capable: true, title: "Sumesh ERP", statusBarStyle: "black-translucent" },
};

export const viewport: Viewport = {
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#F7F8FA" },
    { media: "(prefers-color-scheme: dark)", color: "#0E1726" },
  ],
};

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  const user = await getCurrentUser();
  return (
    <html lang="en-IN" suppressHydrationWarning data-density={user?.density ?? "comfortable"}>
      <body className="min-h-screen antialiased">
        <Providers>{children}</Providers>
      </body>
    </html>
  );
}
