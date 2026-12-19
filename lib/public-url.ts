/** Absolute URL for links printed on paper (QR stickers, PDFs). */
export function publicUrl(path: string): string {
  const base = (process.env.PUBLIC_APP_URL || process.env.BETTER_AUTH_URL || "http://localhost:3000").replace(/\/$/, "");
  return `${base}${path}`;
}
