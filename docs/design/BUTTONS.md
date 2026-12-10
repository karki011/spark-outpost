# Buttons

Status: shipped (2026-11-29). The rules under [The rules](#the-rules) are in force: `pnpm check` and `tests/browser/control-sizes.spec.ts` fail when they are broken. The audit below is the state before the fix. It sits on the spacing scale in [SPACING.md](SPACING.md).

## Short answer

Tap and click sizes are fine: no button measured is under 24px in either direction, and 116 of 178 set `min-height: 28px`. What isn't calculated is **height**: almost every button's height falls out of `padding + line-height + border`, and with half-pixel type sizes that sum lands on 28.75, 29.5, 33.5 or 34.25px. Buttons that sit side by side come out different heights, and text centres on a half pixel.

## What the guidelines say

| Source | Sizes | Spacing | Hierarchy and wording |
| --- | --- | --- | --- |
| [Apple HIG, Buttons](https://developer.apple.com/design/human-interface-guidelines/buttons) | Hit region of at least 44×44pt as a general rule; visionOS sizes 28, 32, 44, 52 and 64pt | About 10px between an image and the button edge; buttons of the same size signal one set of choices, and mixed sizes side by side look inconsistent | Distinguish the preferred choice by style, not size; the primary button answers Return; never give a destructive action the primary role |
| [Material 3, Buttons](https://m3.material.io/components/buttons/specs) | Five sizes, XS to XL; extra-small and small buttons need a 48×48dp target | Small buttons: 16dp side padding (24dp is "not recommended") | Variants elevated, filled, tonal, outlined, text; corner radius set per size, tighter when pressed |
| [WCAG 2.2, 2.5.8](https://www.w3.org/WAI/WCAG22/Understanding/target-size-minimum.html) | 24×24 CSS px minimum, or enough space that a 24px circle around each target touches no other; 44×44 at AAA | A row of 20×20 icon buttons passes with 4px between them and fails with none | — |
| [IBM Carbon, Button style](https://carbondesignsystem.com/components/button/style/) | Fixed heights: 24, 32, 40, 48, 64, 80px | 16px side padding; 16px icons; no label within 16px of the border; 16px between buttons; don't mix sizes in a group | Sentence case, 14px regular label; the primary button goes on the outside of a group |
| [Red Hat, Button](https://ux.redhat.com/elements/button/guidelines/) and [Spacing](https://ux.redhat.com/foundations/spacing/) | Call-to-action buttons: 16px top and bottom, 32px sides (2:1) | Space between buttons from one token (`--rh-space-lg`), `--rh-space-md` when stacked; 8px between a call to action's text and its icon | One primary per page; ordered by hierarchy; one icon per button; verbs, at most 3 words, no punctuation |
| [NN/g, Button states](https://www.nngroup.com/articles/button-states-communicate-interaction/) | — | — | Primary filled, secondary outlined, tertiary plain; focus as an outline, not colour alone; hover after about 150–200ms, pressed within 100–150ms; avoid generic labels like Continue |
| [Atlassian, Button](https://atlassian.design/components/button/usage) | A compact size for tight spaces | — | One primary per area; avoid disabling buttons; no tooltips on disabled buttons; buttons act on the page, links go somewhere |
| [designsystems.com](https://www.designsystems.com/space-grids-and-layouts/) | Element first: decide the button's height, then fit content into it | Worked example: 20px line-height + 8px top and bottom = 36px | — |

Apple's macOS push-button heights did not come through in its published text, so this note relies on the kit's own 28px Mac minimum. Material's per-size heights are drawn in images on its page and were not read.

Where they agree:

1. **Fixed heights, not emergent ones.** A short list of heights, set directly; padding and type fit inside (Carbon, Material, Apple's sizes, Dahl's "element first").
2. **Same row, same height.** Mixed sizes side by side look inconsistent (Apple, Carbon).
3. **Side padding scales with height**, and is the only padding you set (Carbon 16px at every size, Material 16dp).
4. **Icon and gap are fixed per size**: 16px icon, 8px gap is the common pair (Carbon, Red Hat).
5. **One primary per area**, never destructive (Apple, Red Hat, Atlassian).

## What the app does today

Measured in the running app (seeded demo, 1280 × 800, light) across Home, New chat and six Settings pages: 520 buttons, 178 distinct, 120 with a text label. Outlines below are green when a button is exactly 28, 32, 40 or 44px and red otherwise; list rows (the left bar, the Settings sidebar, the chat list) show red because they are rows, not buttons. Left is before the fix, right is after.

![New chat, before and after](buttons/new-chat-before-after.png)

![Settings, Chats and autonomy, before and after](buttons/settings-before-after.png)

![Settings, Spark rules, before and after](buttons/spark-rules-before-after.png)

| Button | Padding | Font / line-height | Height |
| --- | --- | --- | --- |
| Segmented control (`.seg button`) | 5px 0 | 12.5 / 18.75px | **28.75px** |
| Model picker in the message box | 5px 10px | 13 / 19.5px | **29.5px**, between a 32px **+** and a 32px send button |
| Active / History tabs | — | — | **29.5px** |
| Settings action (`.btn` there) | 6px 12px, 1px border | 13 / 19.5px | **33.5px** |
| Select (`.field-button`) | 6px 30px 6px 10px, 1px border | 13.5 / 20.25px | **34.25px**, in the same column as a 28.75px segmented control |
| Context row (Choose project, Chat, Auto) | — | — | 28px |
| Icon buttons in headers | — | — | 32px |

What causes it:

- **Height is never set.** Only the 28px controls (`min-height`) and the icon buttons have a defined height; every other button is padding plus line-height.
- **Half-pixel type.** 12.5, 13.5 and 13px with unitless line-heights give 18.75, 20.25 and 19.5px lines, so heights end in .25, .5 or .75. 73 of 120 text buttons leave an odd number of pixels to split above and below the text, so the label sits half a pixel off centre.
- **No padding rule.** 110 of 120 text buttons have padding off the 4px grid. Horizontal-to-vertical ratios run from 1:1 to 5.3:1 (most common 1.7, 2.4, 1.0). At least 97 rules in 65 CSS files set a button's padding or height, with 38 distinct padding values.
- **The shared button is overridden.** `ui/controls.css` defines `.btn` as 9px 16px at 14px; Settings re-sizes it to 6px 12px at 13px.
- **Icons and gaps vary.** Icons are 16, 14 and 12px; the gap between icon and label is 6, 10, 5 or 8px.
- **Five font sizes** on text buttons: 14, 12.5, 13.5, 12 and 13px. Five radii: 10, 16, 13, 6px and pills.

## The rules

The shared controls live in `apps/web/src/ui/buttons.css` (`.btn`, `.seg`, `.field-button`) and `apps/web/src/ui/controls.css` (`.inp`), on the tokens in `apps/web/src/ui/tokens.css`.

| Size | Height | Classes | Side padding | Use |
| --- | --- | --- | --- | --- |
| Extra small | 28px (`--control-xs`) | `btn xs`, `field-button xs`, each `.seg` button | 12px | Banners, compact card actions, segmented options |
| Small | 32px (`--control-sm`) | `btn sm`, `field-button`, `.inp`, `.seg`, the message box's buttons | 12px | The default: dialog and form actions, selects, inputs |
| Medium | 40px (`--control-md`) | `btn` with no size | 16px | Onboarding and other single prominent actions |

1. **Pick a size class; never size a shared control in feature CSS.** No `height`, `min-height`, `line-height` or top and bottom padding on `.btn`, `.seg`, `.field-button` or `.inp` outside the shared files. Side padding, colour, type and margins are fine. Touch layouts (`ui/touch.css`) keep the visual size and grow the hit area to 44px with a `::before`.
2. **Height is set, text is centred by it.** Every size sets `height` and a whole-pixel `line-height` (`--control-line`, 20px), with no top or bottom padding, so the label lands on a whole pixel whatever its font size.
3. **Same row, same size.** The message box's **+**, model picker and send are all 32px; a segmented control (32px track, 28px options) lines up with a select or input (32px).
4. **A new kind of button** either uses `.btn` with a size class or sets its own `height` from `--control-*` and `line-height: var(--control-line)`, as `.mbtn` and the chat list's Active and History tabs do.
   A button whose label may wrap (the chat's reply options) adds `wrap`: it keeps its size class's height as a minimum and grows with its text.
5. **Icon and gap**: 16px icons with an 8px gap (`--space-2`); 4px (`--space-1`) on `xs`.
6. **Between buttons**: 8px (`--space-2`) in a group, 12px (`--space-3`) between groups.
7. **Hierarchy**: one filled primary per area, on the outside of the group; never the destructive action, which uses danger styling and never answers Return; secondary outlined; tertiary plain.
8. **Labels**: a verb, sentence case, at most 3 words where possible, no punctuation except the ellipsis the app already uses for a button that opens a dialog (**Add folder…**). Verb first, at most 3 words plus the count: **Add to message**, **Add 2 to message**. A disabled button keeps its label and never turns into an instruction (not **Add items to message**).

Font sizes were left as they were (14, 13 and 12.5px); with whole-pixel line-heights they no longer move a button's height. Moving to whole-pixel type is part of the type-scale decision in [SPACING.md](SPACING.md#out-of-scope-the-type-scale).

Rows that act as buttons (the left bar, the Settings sidebar, the chat list) are rows, not buttons, and are not covered here yet.

## How it is checked

- `pnpm check` runs `scripts/control-sizes.ts` through the source rules: a size property on a shared control in any other CSS file fails, except inside a media query.
- `tests/browser/control-sizes.spec.ts` measures every visible shared control on Home, New chat and four Settings pages and fails on any height outside the sizes above, or when buttons that share a row have different heights.
