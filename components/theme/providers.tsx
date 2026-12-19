"use client";
import { ThemeProvider } from "next-themes";
import { Toaster } from "sonner";
import { TooltipProvider } from "@/components/ui/overlay";

export function Providers({ children }: { children: React.ReactNode }) {
  return (
    <ThemeProvider attribute="class" defaultTheme="system" enableSystem disableTransitionOnChange>
      <TooltipProvider>
        {children}
        <Toaster
          position="bottom-right"
          toastOptions={{
            classNames: {
              toast: "!bg-surface !border-border !text-foreground !rounded-lg !text-sm",
              description: "!text-muted",
              actionButton: "!bg-accent !text-accent-foreground",
            },
          }}
        />
      </TooltipProvider>
    </ThemeProvider>
  );
}
