"use client";
import { Dialog as D } from "radix-ui";
import { Bot, Sparkles } from "lucide-react";
import { SheetContent } from "@/components/ui/overlay";
import { Badge } from "@/components/ui/badge";
import { useUi } from "./ui-store";

const EXAMPLES = [
  "Which rental machines are free next week above 4000 LPH?",
  "What is the outstanding for the demo utility customer?",
  "ड्राफ्ट कोटेशन: 6000 LPH डबल स्टेज प्लांट",
  "આજે કયા AMC વિઝિટ બાકી છે?",
];

/** AI assistant slide-over. Read-only tools + draft-only actions arrive in Phase 5. */
export function AssistantPanel() {
  const { assistantOpen, setAssistantOpen } = useUi();
  return (
    <D.Root open={assistantOpen} onOpenChange={setAssistantOpen}>
      <SheetContent title="Assistant">
        <div className="flex flex-col gap-4 p-4">
          <div className="rounded-lg border border-border bg-surface-2 p-4">
            <div className="mb-2 flex items-center gap-2">
              <Bot className="size-4 text-accent-text" />
              <span className="text-sm font-semibold">Coming in Phase 5</span>
              <Badge tone="attention">Preview</Badge>
            </div>
            <p className="text-sm text-muted">
              Ask in English, Hindi or Gujarati. The assistant reads your data through permission-checked, read-only tools and can only create <b>drafts</b>. It never posts or sends anything on its own.
            </p>
          </div>
          <div>
            <p className="mb-2 text-xs font-medium text-subtle">You will be able to ask</p>
            <ul className="space-y-1.5">
              {EXAMPLES.map((e) => (
                <li key={e} className="flex items-start gap-2 rounded-md border border-border px-3 py-2 text-sm">
                  <Sparkles className="mt-0.5 size-3.5 shrink-0 text-accent-text" /> {e}
                </li>
              ))}
            </ul>
          </div>
        </div>
      </SheetContent>
    </D.Root>
  );
}
