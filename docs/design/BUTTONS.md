# Buttons

Status: research and proposal (2026-11-29). Nothing here is applied yet. It sits on the spacing scale in [SPACING.md](SPACING.md).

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

Measured in the running app (seeded demo, 1280 × 800, light) across Home, New chat and six Settings pages: 520 buttons, 178 distinct, 120 with a text label. Outlines below are green when a button is exactly 28, 32 or 44px and red otherwise; list rows (the left bar, the Settings sidebar) show red because they are rows, not buttons.

![New chat with button heights](buttons/new-chat-heights.png)

![Settings, Chats and autonomy, with button heights](buttons/settings-heights.png)

![Settings, Spark rules, with button heights](buttons/spark-rules-heights.png)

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

## Proposal

Three button heights, set with `height` (or `min-height` where a label can wrap), with `line-height` equal to the height minus borders so text is always centred on a whole pixel:

| Size | Height | Side padding | Icon | Icon–label gap | Label | Use |
| --- | --- | --- | --- | --- | --- | --- |
| Small | 28px | 12px (`--space-3`) | 14px | 4px (`--space-1`) | 12px | Default on the Mac: toolbars, rows, segmented controls, pickers, the context row |
| Regular | 32px | 12px (`--space-3`) | 16px | 8px (`--space-2`) | 13px | Dialog and form actions, the message box's buttons, selects |
| Touch | 44px | 16px (`--space-4`) | 16px | 8px (`--space-2`) | 14px | Phone and touch layouts (`ui/touch.css`) |

Rules:

1. **Same row, same size.** The message box's +, model picker and send are all Regular; a segmented control and a select in one column are the same size.
2. **Set height, never vertical padding.** Vertical padding is 0; the height and line-height do the work.
3. **Icon-only buttons are square** at the same three heights.
4. **One radius per size** from the existing `--r-sm`; pills only for chips.
5. **Between buttons**: 8px (`--space-2`) in a group, 12px (`--space-3`) between groups.
6. **Hierarchy**: one filled primary per area, on the outside of the group; never the destructive action, which uses danger styling and never answers Return; secondary outlined; tertiary plain.
7. **Labels**: a verb, sentence case, at most 3 words where possible, no punctuation except the ellipsis the app already uses for a button that opens a dialog (**Add folder…**).
8. **Type**: whole-pixel label sizes only (12, 13, 14). The broader type scale stays a separate decision, as in [SPACING.md](SPACING.md#out-of-scope-the-type-scale).

## Adopting it

1. Define the three sizes once in `ui/controls.css` (`.btn` plus `data-size="small|regular|touch"`, and the same for `.seg`, `.field-button` and icon buttons) on the `--space-*` tokens.
2. Remove feature-level padding and height overrides, starting with Settings, the message box and the segmented controls.
3. Add a browser check that every visible button is exactly 28, 32 or 44px tall (rows excluded), using the measurement behind these screenshots.
4. Regenerate the guide screenshots afterwards.
