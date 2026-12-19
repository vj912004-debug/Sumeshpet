# "Oil & Steel": Control Room design language

Live reference: **/design** (signed in).

| Token | Light | Dark | Use |
|---|---|---|---|
| background | #F7F8FA | #101A2B | page base |
| surface / surface-2 | #FFF / #F0F2F5 | #18243A / #1E2B44 | cards, headers |
| border / border-strong | #D5DBE3 / #B9C2CE | #2E3E5C / #3D5075 | hairlines, inputs |
| selected | #E8EEF6 | #24365A | active nav, selected rows, current chain chip |
| info (steel blue) | #3B6EA5 | #6FA3DC | focus ring, checked toggles, links |
| accent (oil-gold) | #E8A317 | #E8A317 | **only** the primary action and "needs attention" |
| success (teal) | #0E8F7E | #2CC2AD | healthy, converted, available |
| danger (coral) | #D4523F | #F0745F | overdue, blocked, cancelled |

- Inter for UI, JetBrains Mono (tabular numerals) for numbers.
- 8px radius, 1px hairlines, no gradients, almost no shadows. Motion is 150ms ease-out and respects `prefers-reduced-motion`.
- **Density**: `data-density="comfortable|compact"` on `<html>` drives `h-ctl`, `h-row` and `px-cell`. It is saved per user.
- **Theme**: a Light/Dark switch sits in the top bar and on the login page; the user menu also offers System. The choice is saved per user (the login page keeps it on the device).

Signature components: `DocChainStrip`, `NextBestActionBar`, `SplitView` + `DataTable` (↑/↓ navigation, column chooser, CSV export), `LineGrid` (Tab/Enter, Alt+N, Ctrl+D, live GST totals), `CommandPalette` (Ctrl/⌘+K), `StatTile`, `EmptyState`, `Timeline`, `StatusPill`, `Field` (with the "fetched from …" hint).
