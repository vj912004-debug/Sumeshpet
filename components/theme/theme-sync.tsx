"use client";
import { useEffect } from "react";
import { useTheme } from "next-themes";

/** On a fresh device, adopt the theme saved on the user's profile. */
export function ThemeSync({ saved }: { saved: string }) {
  const { setTheme } = useTheme();
  useEffect(() => {
    if (!localStorage.getItem("theme") && saved) setTheme(saved);
  }, [saved, setTheme]);
  return null;
}
