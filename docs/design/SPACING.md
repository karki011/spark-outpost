# Spacing

Status (2026-11-29): the `--space-*` tokens are in `apps/web/src/ui/tokens.css` and the shared buttons and controls use them ([BUTTONS.md](BUTTONS.md)); the rest of the app is not migrated yet. It covers what the sources say, what the app does today, a proposed scale and what happens on screen if we adopt it.

## Sources

| Source | Read | What it gives |
| --- | --- | --- |
| [Red Hat Design System, Spacing](https://ux.redhat.com/foundations/spacing/) | Up to its Layout section; the page was cut off there, so its layout table may be incomplete | A 4px base, every spacer a multiple of 4 from 4 to 80px, no new spacers (combine existing ones), one 6px exception for form fields only, headline-to-body and body-to-button pairings, fixed button padding (16 top and bottom, 32 sides) |
| [designsystems.com, Space, grids and layouts](https://www.designsystems.com/space-grids-and-layouts/) (Elliot Dahl) | All | An 8pt scale with a 4pt half step for icons and small text, a 4pt baseline (line-heights divisible by 4), "element first" versus "content first" sizing, why 5pt bases and 1.5× scales blur, columns and gutters |
| [Supercharge, Ultimate UI spacing cheat sheet](https://supercharge.design/articles/ultimate-ui-spacing-cheat-sheet) | All | 4 or 8pt increments; small space inside components, medium between related components, large between sections; line-height 1.3–1.6× for body, 0.9–1.2× for headlines, 1.4–1.7× for tiny text; paragraph spacing 0.3–0.7× the line-height |
| [Usman Writes, The Ultimate UI Spacing Cheat Sheet](https://pixicstudio.medium.com/ui-spacing-guide-8pt-grid-system-26cf12264438) (also the attached PDF) | Intro and hero diagram only; the rest is behind Medium's paywall | An 8-point system; the diagram uses 24px outer padding, 16px between blocks and 16px between cards; "cramped versus clear": the same card reads in half a second once each element gets room |

Where they agree:

1. **One base unit, a short fixed scale.** 4px base (Red Hat) or 8px with a 4px half step (Dahl, Usman). Both put every value on the 4px grid.
2. **Space follows the relationship.** Less space inside a thing than between things; the most between sections (proximity).
3. **Don't invent values.** Combine scale steps instead of adding 6, 10 or 14.
4. **Exceptions are named and scoped.** Red Hat's 6px is allowed in one pattern and nowhere else.
5. **Type sits on the same grid.** Line-heights in multiples of 4 so text and boxes line up.

## What the app does today

Measured on `origin/main` at `5d3a81a72` across 316 CSS files in `apps/web/src` (4,931 `padding`, `margin` and `gap` declarations, 5,399 numeric values). `em` values and `calc()` are skipped; `rem` is counted as 16px. Inline style objects in `.tsx` hold only 8 values, so they don't change the picture.

There are **no spacing tokens**. `theme.css` defines colours only; the few spacing variables (`--chat-gutter`, `--turn-indent`, `--turn-gap` and similar) are local to one feature.

| Bucket | Values | Share |
| --- | --- | --- |
| On the 8px grid (8, 16, 24, 32…) | 1,267 | 23.5% |
| On the 4px grid only (4, 12, 20, 28…) | 1,215 | 22.5% |
| Hairlines (1, 2px; optical nudges, not violations) | 489 | 9.1% |
| **Off the 4px grid** | **2,428** | **45.0%** |

The most used values, in order: 8px (1,004), **6px (857)**, **10px (685)**, 4px (615), 12px (510), 2px (412), **14px (286)**, 16px (188), **18px (126)**. 46 distinct values are in use.

The off-grid values split into two kinds:

- **Halfway values** (6, 10, 14, 18, 22, 26, 30, 34): 2,020 uses, 37.4% of everything. Each sits exactly between two 4px steps, so "snap to the nearest" has no answer for them. This is the real decision.
- **Odd values** (3, 5, 7, 9, 11, 13): 408 uses. These have a clear nearest step.

The files furthest off the grid: `calendar/today.css` (35 of 73 values), `analytics/analytics.css` (33/63), `settings/settings.css` (32/66), `tickets/ticket-detail.css` (32/71), `chat/project/project.css` (31/43), `map/map-sheet.css` (30/46).

Related numbers that the spacing change touches:

- **Control heights** are already on the grid: 28px (170 uses) and 44px (100) dominate, matching the 28px Mac and 44px touch minimums.
- **Type is not.** Font sizes are mostly 12, 13, 12.5 and 13.5px with unitless line-heights (1.45, 1.5, 1.4). 12.5 × 1.45 ≈ 18.1px, so text lines never land on a 4px baseline.
- **Radii** mix 2, 3, 4, 5, 6, 8 and 10px.

## Proposal

### Base: 4px, with 8px as the default step

A strict 8pt grid doesn't fit this app: the kit's Mac control minimum is 28px (4 × 7). A 4px base keeps 28px legal, matches Red Hat, and is the "half step" Dahl allows. Reach for multiples of 8 first; use 4, 12, 20 and 28 where 8 steps are too coarse.

### Tokens

In `apps/web/src/ui/tokens.css`, shared by every theme (`theme.css` stays colours only):

| Token | Value | Use |
| --- | --- | --- |
| `--space-1` | 4px | Icon to label, tight inline groups, chip padding |
| `--space-2` | 8px | Default gap; padding inside rows, buttons and inputs |
| `--space-3` | 12px | Card and popover padding, gap between related controls |
| `--space-4` | 16px | Gap between cards and between groups in a panel |
| `--space-5` | 20px | Dialog and pane padding (compact) |
| `--space-6` | 24px | Dialog and pane padding, gap between sections in a panel |
| `--space-8` | 32px | Gap between page sections |
| `--space-10` | 40px | Page top padding, empty states |
| `--space-12` | 48px | Large empty states, onboarding |
| `--space-16` | 64px | Hero and marketing only |

1px and 2px stay literal: borders, focus offsets and optical nudges are not spacing.

### Rules

1. **Inside < between < around.** Padding inside a component is smaller than the gap between components, which is smaller than the gap between sections (Supercharge, Usman).
2. **Rows and controls are element first.** Their height comes from `min-height` (28px Mac, 44px touch, or 32px for roomy rows) with horizontal padding only; vertical padding doesn't decide row height. This keeps list density stable while the padding values change (Dahl).
3. **Panels and cards are content first.** Their size comes from content plus `--space-*` padding.
4. **No new values.** If no step fits, combine two steps or change the layout (Red Hat).
5. **One named exception at most.** If 6px proves necessary somewhere (Red Hat keeps it for form fields), name it as a local variable in that feature, never a global token.
6. **Text to its controls**: title to body `--space-2`, body to its buttons `--space-4`, section heading to its first row `--space-3`.

### Migrating halfway values

Three ways to round 6, 10, 14, 18…; all change the same 2,428 values (45%) and cut 46 distinct values to 27:

| Scenario | Rule | Net change across all values |
| --- | --- | --- |
| Tighter | Round down (6→4, 10→8, 14→12) | −4,000px |
| Airier | Round up (6→8, 10→12, 14→16) | +4,080px |
| **Toward 8 (recommended)** | Go to the neighbouring multiple of 8 (6→8, 10→8, 14→16, 18→16, 22→24) | +780px |

Toward 8 changes almost every value but keeps each file's overall size close to today (`today.css` −7px, `settings.css` −7px, `ticket-detail.css` +2px), so pages keep their proportions while landing on the scale. Odd values go to the nearest step (3→4, 5→4, 7→8, 9→8, 11→12, 13→12).

## What happens on screen

Screenshots from the seeded demo (1280 × 800, light), taken by rewriting every `padding`, `margin` and `gap` value in the live stylesheets; nothing else changed. Left is today, right is the scenario. These are a 2026-11-29 snapshot for this proposal: delete `spacing/` once it is decided.

### Toward 8

![Home today and toward 8](spacing/home--eight.png)

Home barely moves: its spacing is already mostly 8, 16 and 24.

![New chat today and toward 8](spacing/new-chat--eight.png)

![Settings, Connectors, today and toward 8](spacing/settings-connectors--eight.png)

![Settings, General, today and toward 8](spacing/settings-general--eight.png)

Lists are where it shows. Rows whose height comes from padding grow: the Settings sidebar row (`.set-nav button` in `settings/settings.css`) is `padding: 7px 10px` with no `min-height`, so it becomes `8px 8px` and each row gains 2px. Pitches below are measured from the screenshots, so treat them as approximate:

| List | Row pitch today | Toward 8 | Effect |
| --- | --- | --- | --- |
| Chats side panel | 35px | 39px | About one fewer chat per screen in 12 |
| Settings sidebar | 35px | 37px | **About** drops below the fold at 800px |
| Connectors cards | 81px | 85px | **Cloudflare** drops below the fold |
| Left bar | 52px | 51px | Unchanged |

This is why rule 2 matters: setting row heights with `min-height` before changing padding should keep today's density (not yet tested).

### Tighter and airier

![Settings, General, rounded down](spacing/settings-general--tight.png)

![Settings, General, rounded up](spacing/settings-general--airy.png)

Tighter is hard to tell from today at this size; of the 6px values, 343 are `gap` and 137 are `padding`. Airier pushes every list and the whole dialog body down by about 6–8% and feels looser than the rest of the app.

## Out of scope: the type scale

Following the 4px baseline (Dahl) means line-heights of 16, 20 or 24px. Today's 12.5 and 13.5px sizes with unitless line-heights don't produce them. That is a separate decision with its own blast radius (every text block, the contrast audit, the docs screenshots), so this proposal leaves type alone. If taken up: 12/16, 13/20, 14/20, 16/24, 22/28, and drop the half-pixel sizes.

## Adopting it

1. ~~Add the `--space-*` tokens~~ (done, `ui/tokens.css`).
2. Add a source rule to `pnpm check` that fails on a new off-grid `padding`, `margin` or `gap` value in feature CSS (1 and 2px allowed, local named variables allowed).
3. Migrate one feature at a time, worst first (`today.css`, `analytics.css`, `settings.css`, `ticket-detail.css`), setting row heights with `min-height` before changing padding, and compare against the browser screenshot specs.
4. Regenerate the guide screenshots with `pnpm docs:screenshots` once the shared surfaces are done.
