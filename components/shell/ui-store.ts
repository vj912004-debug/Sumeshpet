"use client";
import { create } from "zustand";
import { persist } from "zustand/middleware";

/** UI-only state (never business data). */
type UiState = {
  railCollapsed: boolean;
  toggleRail: () => void;
  paletteOpen: boolean;
  setPaletteOpen: (v: boolean) => void;
  assistantOpen: boolean;
  setAssistantOpen: (v: boolean) => void;
  /** a question handed to the assistant (from the palette); the panel sends it once */
  assistantPrompt: string | null;
  askAssistant: (prompt: string) => void;
  clearAssistantPrompt: () => void;
};

export const useUi = create<UiState>()(
  persist(
    (set) => ({
      railCollapsed: false,
      toggleRail: () => set((s) => ({ railCollapsed: !s.railCollapsed })),
      paletteOpen: false,
      setPaletteOpen: (paletteOpen) => set({ paletteOpen }),
      assistantOpen: false,
      setAssistantOpen: (assistantOpen) => set({ assistantOpen }),
      assistantPrompt: null,
      askAssistant: (assistantPrompt) => set({ assistantPrompt, assistantOpen: true }),
      clearAssistantPrompt: () => set({ assistantPrompt: null }),
    }),
    { name: "erp.ui", partialize: (s) => ({ railCollapsed: s.railCollapsed }) },
  ),
);
