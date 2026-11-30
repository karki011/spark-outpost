# Corners and shadows

Status: research and proposal (2026-11-29). Nothing here is applied yet. It sits beside [SPACING.md](SPACING.md) and [BUTTONS.md](BUTTONS.md).

## Short answer

- **Corners**: the two radius tokens (`--r` 16px, `--r-sm` 10px) are used 502 times, but 259 corners are hard-coded in 20 different pixel values. Those ignore the theme: the High Contrast themes set `--r` to 4px and `--r-sm` to 2px for a sharp look, and every hard-coded corner stays round there. Nested corners mostly don't follow the outer-minus-gap rule.
- **Shadows**: there is no elevation scale. 92 drop-shadow layers use 42 different values (28 different offset and blur pairs), and three features each define their own `--card-shadow`.

## Sources

| Source | Read |
| --- | --- |
| [Samuel N., Rounded corners in UI design](https://samuelnbr.com/blog/rounded-corners-ui-design) (23 September 2026) | All |
| [Constrainly, Border radius UI design guide](https://constrainly.com/blog/border-radius-ui-design-guide) (updated 9 November 2026) | All |
| [Alexandra Basova, Building a consistent corner radius system in UI](https://medium.com/design-bootcamp/building-a-consistent-corner-radius-system-in-ui-1f86eed56dd3) (20 October 2025) | All |
| [LogRocket, Shadows in UI design](https://blog.logrocket.com/ux-design/shadows-ui-design-tips-best-practices/) (Chinwike Maduabuchi, May 2025) | All |
| [Dhiraj Kothalkar, Everything about shadow](https://medium.com/@dhirajkothalkar/everything-about-shadow-ui-guide-5f3fb94894c4) (10 August 2025) | All |

## What the corner sources agree on

1. **A few steps, bigger shapes get bigger radii.** Group elements by their shortest side and give each group one radius (Basova). Constrainly's defaults: 4px for tags and compact buttons, 8px for buttons, inputs and small cards, 16px for cards, modals and panels, 9999px for pills, avatars and switches, 0–4px for tables and dense data.
2. **Nested corners are concentric: inner = outer − gap.** A 24px card with 8px padding gives its image a 16px corner. The same radius inside and out makes the corner gap about 41% thicker than the sides. When the gap is larger than the outer radius, the inner corner goes square: `max(0px, var(--radius) - var(--pad))` (all three sources; Samuel cites Apple and Material 3 doing the same).
3. **Pills use `999px`, never `50%`.** `50%` turns a wide button into an ellipse (Samuel).
4. **Semantic names and a separate pill token**, so the whole interface can be made rounder or sharper by changing values, not structure (Basova, Constrainly).
5. **Keep corners sharp where shapes join**, point (pins, speech-bubble tails) or hold dense data (Samuel).
6. **Radius and shadow should agree** about how soft a surface is (Constrainly).
7. Rounding is a mild preference, not a usability win: curved shapes are liked a little more (a 2022 meta-analysis of 61 studies), with no measured effect on clicks (Samuel).

## What the shadow sources agree on

1. **Light comes from above**: shadows fall below (positive y), raised edges are a touch lighter on top (Kothalkar, LogRocket).
2. **Elevation means distance**: small, tight shadows for slightly raised things (buttons), medium for dropdowns and popovers, large for dialogs (Kothalkar).
3. **A fixed set of about five shadows**, growing roughly linearly from smallest to largest, defined once as tokens (Kothalkar, LogRocket).
4. **Soft over heavy**: lower opacity, more blur; layer a tight shadow with a wide one for realism (LogRocket).
5. **Match the surface**: on coloured surfaces use a darker tint of that colour, not grey; on near-black surfaces a shadow disappears, so use a lighter surface, a border or a faint glow instead (LogRocket).
6. **Elevation can respond**: lift a dragged item, drop the shadow when pressed (Kothalkar).
7. **Hierarchy**: a card casts a stronger shadow than a tag; too many shadows make an interface noisy (LogRocket).

## What the app does today

Counted in `apps/web/src` on this branch.

### Corners

| Kind | Uses |
| --- | --- |
| `var(--r-sm)` (10px; 2px in High Contrast; 11px in the bold themes) | 364 |
| `var(--r)` (16px; 4px; 18px) and `calc()` on it | about 138 |
| Pills, `999px` | 133 |
| `50%` | 125 |
| Hard-coded pixels: 6, 5, 4, 8, 3, 2, 10, 7, 12, 18, 14, 13, 9, 16… (20 values) | 259 |

Measured in the running app on Home, New chat and four Settings pages (66 distinct rounded elements): no wide element uses `50%`, so there are no accidental ellipses. Corners in use: 10px (32), 16px (7), pills (4), and one or two each of 3, 4, 5, 6, 7, 8, 12, 13, 14, 20 and 22px. The Settings window is 22px and the chat list panel 20px, both hard-coded. Eleven nested corners break the outer-minus-gap rule, for example:

| Inner | Outer | Gap | Inner today | Inner by the rule |
| --- | --- | --- | --- | --- |
| Buttons in the message box | Message box (16px) | 9px | 10px | 7px |
| Rows in the Today so far card | Card (16px) | 9px | 10px | 7px |
| Theme previews in the tint cards | Tint card (16px) | 7px | 12px | 9px |
| Icon buttons in the Settings window | Window (22px) | 15px | 10px | 7px |
| The message field in the message box | Message box (16px) | 1px | 10px | 15px |

Every element gets `corner-shape: squircle` from `app/base.css`, which gives Apple-like continuous corners where the browser supports it, except where feature CSS sets `corner-shape: round` (252 rules in 138 files, mostly pills and circles); a migration keeps those overrides.

### Shadows

- 222 `box-shadow` declarations. Many are not shadows at all but borders and focus rings drawn with `inset 0 0 0 1px` or `0 0 0 2px`; that use is fine and stays.
- 92 real drop-shadow layers with 42 distinct values. The most common: `0 16px 48px` (18), `0 1px 2px` (13), `0 1px 3px` (8), `0 24px 80px` (6), then `3/12`, `6/20`, `12/32`, `10/32`, `10/30`, `8/24`, `12/40`, `8/22`, `18/48`, `8/28`, `18/60`…
- Only the focus ring is a global token (`--focus-ring`). `--card-shadow` is defined separately in three provider files and `--set-card-shadow` in Settings; the island has its own.
- The same black `rgba(0, 0, 0, …)` shadows are used in dark themes, where they barely show.

## Proposal

### Corner scale

Semantic tokens in `ui/tokens.css`, each overridable per theme (High Contrast keeps its sharp values by setting them all small):

| Token | Default | High Contrast | Use |
| --- | --- | --- | --- |
| `--r-xs` | 6px | 2px | Tags, badges, chips that aren't pills, small inner items under 24px tall, code spans |
| `--r-sm` | 10px | 2px | Controls 28–40px tall: buttons, inputs, selects, rows, menu items |
| `--r` | 16px | 4px | Cards, panels, popovers, dialogs, the message box |
| `--r-pill` | 999px | 999px | Pills, switches, avatars, round icon buttons |

Rules:

1. **Use a token, never a pixel value**, so themes can change the feel in one place.
2. **Nested corners subtract the gap**: `border-radius: max(0px, calc(var(--r) - <gap>))`. The segmented control already does this (`calc(var(--r-sm) - 2px)` inside a 2px track).
3. **Pills are `var(--r-pill)`**; `50%` only on elements that are always square (dots, avatars).
4. **Square where things join**: a table, a split pane, a docked panel edge, a speech-bubble tail.

### Elevation scale

Four shadows in `ui/tokens.css`, each two layers (a tight contact shadow plus a soft ambient one), defined per theme:

| Token | Use | Light themes |
| --- | --- | --- |
| `--shadow-1` | Raised controls, the segmented indicator, cards on hover | `0 1px 2px rgb(0 0 0 / 8%), 0 1px 3px rgb(0 0 0 / 6%)` |
| `--shadow-2` | Cards that float, tooltips, the island at rest | `0 2px 4px rgb(0 0 0 / 6%), 0 6px 20px rgb(0 0 0 / 10%)` |
| `--shadow-3` | Menus, popovers, dropdowns, the command bar | `0 4px 8px rgb(0 0 0 / 8%), 0 16px 48px rgb(0 0 0 / 18%)` |
| `--shadow-4` | Dialogs, sheets, the Settings window | `0 8px 16px rgb(0 0 0 / 10%), 0 24px 80px rgb(0 0 0 / 30%)` |

Rules:

1. **Pick a level by what the surface is**, not how it looks: four levels cover today's 42 values.
2. **Dark themes lift with the surface, not the shadow**: a raised surface uses `--panel` or `--raise`, plus a 1px `--line` border; the shadow tokens there keep only the contact layer.
3. **Borders and focus rings stay as `box-shadow` rings**; the scale is only for elevation.
4. **One change per interaction**: a dragged item goes up one level; a pressed button drops its shadow.

## Adopting it

1. Add `--r-xs`, `--r-pill` and `--shadow-1` to `--shadow-4` to `ui/tokens.css`, with theme overrides beside `--r` and `--r-sm`.
2. Replace hard-coded corners feature by feature, worst first, checking the High Contrast themes in the browser.
3. Replace drop shadows with the four levels; remove the per-feature `--card-shadow` definitions.
4. Extend the `pnpm check` source rule to flag a raw pixel `border-radius` and a raw drop shadow in feature CSS once the migration is done.
