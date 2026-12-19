# "Oil & Steel": Control Room design language

Live reference: **/design** (signed in).

| Token | Light | Dark | Use |
|---|---|---|---|
| background | #F7F8FA | #0E1726 | page base |
| surface / surface-2 | #FFF / #F0F2F5 | #131E30 / #19263B | cards, headers |
| accent (oil-gold) | #E8A317 | #E8A317 | the one primary action; "needs attention" |
| success (teal) | #0E8F7E | #2CC2AD | healthy, converted, available |
| danger (coral) | #D4523F | #F0745F | overdue, blocked, cancelled |

- Inter for UI, JetBrains Mono (tabular numerals) for numbers.
- 8px radius, 1px hairlines, no gradients, almost no shadows. Motion is 150ms ease-out and respects `prefers-reduced-motion`.
- **Density**: `data-density="comfortable|compact"` on `<html>` drives `h-ctl`, `h-row` and `px-cell`. It is saved per user.
- **Theme**: light / dark / system (next-themes), saved per user.

Signature components: `DocChainStrip`, `NextBestActionBar`, `SplitView` + `DataTable` (↑/↓ navigation, column chooser, CSV export), `LineGrid` (Tab/Enter, Alt+N, Ctrl+D, live GST totals), `CommandPalette` (Ctrl/⌘+K), `StatTile`, `EmptyState`, `Timeline`, `StatusPill`, `Field` (with the "fetched from …" hint).
