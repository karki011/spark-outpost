# Phone and tablet layout rules

One set of queries decides the layout. CSS has no custom media in this build (Vite's default CSS pipeline, and `public/*.css` is served as written), so the queries are written out and `pnpm check:source` refuses any other phone-width query in `apps/web`.

## Queries

| Name   | Query                                                              | Use                                                                 |
| ------ | ------------------------------------------------------------------ | ------------------------------------------------------------------- |
| Phone  | `(max-width: 640px), (max-height: 500px) and (pointer: coarse)`    | The bottom bar keeps Camps and More with one optional shortcut. Camps opens a full-width drawer. A phone on its side matches through the second half. |
| Not phone | `not ((max-width: 640px) or ((max-height: 500px) and (pointer: coarse)))` | Desktop-only rules that must not reach a phone.                    |
| Tablet | `(max-width: 899px)`                                               | Narrower than the Mac app can get (its window stops at 900px): stack two-column pages. |
| Dock   | `(min-width: 1101px)`                                              | The Work panel may dock. Below 1280px it docks only while the chat sidebar is hidden; `tasks/work-panel-state.ts` decides and marks an overlaid panel with `.over`. |
| Touch  | `(pointer: coarse)`                                                | Finger-sized targets and 16px inputs (`ui/touch.css`).              |
| No hover | `(hover: none)`                                                  | Show hover-only controls, hide key hints.                           |

JavaScript reads the same queries from `apps/web/src/ui/breakpoints.ts` (`usePhone`, `useMediaQuery`). Do not write a width in a `matchMedia` call anywhere else.

Layout steps inside the desktop range (1000, 1180, 1240, 1300px), container queries, and the island window's own rule are not phone rules and stay where they are.

## Touch

- Shared controls keep their drawn size and get a 44px hit area from a `::before` in `ui/touch.css`. Add a new small control's class to that list instead of sizing it by hand.
- Text inputs are 16px on touch so iOS does not zoom the page on focus.
- A control that appears on hover needs a line in the `(hover: none)` rule of the file that hides it, or in `ui/touch.css` when it is shared.

## Viewport

- The shell is `100dvh` tall. Popover and sheet heights use `dvh`, not `vh`.
- `viewport-fit=cover` is on: the phone shell pads itself with `env(safe-area-inset-*)` (app top and sides, tab bar, drawer, full-screen dialogs). A sheet that reaches the bottom of the screen pads itself: `phone-sheet-inset`, or its own rule for the Work panel and **Search & commands**. A sheet inside a page (the Camp map's) ends above the tab bar and needs none.
- `ui/viewport-clamp.ts` keeps a popover on screen. `usePopover` applies it; `MenuShell` uses the same clamp for context menus.
- While the on-screen keyboard is open (`app/touch-viewport.ts`), the tab bar hides and the shell shrinks to the visible height.

## Sheets and back

A bottom sheet on the phone uses `usePhoneSheet` (`apps/web/src/ui/phone-sheet/`): the sheet element gets `phone-sheet`, its header gets `phone-sheet-handle` and the hook's pointer handlers.

- The handle draws the grabber and is the only place a drag starts, so content inside the sheet scrolls as usual. Buttons, links and fields in the header keep their taps.
- The sheet follows the finger. Let go past 30% of its height (160px at most), or flick down, and it closes; let go earlier, or after turning back up, and it springs back. With Reduce Motion it closes or returns with no travel.
- Pass `locked` while the sheet holds unsaved input: it resists and never closes by a drag.
- Drags answer touch and pen in the phone layout only. The Mac keeps Esc and the scrim.

| Sheet | Grabber and drag | Bottom inset |
| --- | --- | --- |
| File preview (`.fsheet`) | Yes | `phone-sheet-inset` |
| Spark editor (`.tm-sheet`) | Yes, locked once edited | `phone-sheet-inset` |
| Camp map file details and Review areas (`.map-sheet`, `.map-review`) | Yes | Not needed |
| Work panel (`.wp`) | Yes | Its own |
| Search & commands (`.command-sheet`) | Yes | Its own |
| Image viewer (`.lightbox`) | No: a centred dialog | Not needed |

Back closes the top layer (`useBackLayer`, same folder), only in the phone layout on a touch device. Layers have a fixed order whatever order they opened in: a sheet, then Settings, then the Camps drawer, then the chat, which back leaves for the chat list (`app/use-phone-back.ts`); from the list, back leaves Spark. A sheet inside a chat is a layer only while that chat is on screen (`useChatOnScreen`).

Where the browser has `CloseWatcher` there is one watcher per open layer and history is untouched. Elsewhere one guard entry (`sparkBack` in its state) sits above the entry it started on while any layer is open: back onto that entry closes the top layer and the guard is put back if layers remain, and it is taken back when the last layer closes another way. A hash navigation (Settings, Docs, providers) adds its own entry and closes nothing. When the app then rewrites the address on the guard (closing Settings clears its hash), the stack steps back and gives the entry beneath the same address, so a later back cannot reopen what was closed.

The Camps drawer follows the finger on an edge swipe (`conversations/edge-swipe.ts`) and opens or closes after 60px, as before.

## Checks

`tests/browser/phone-sheets.spec.ts` covers back, drags and the desktop layout. Feel, the notch and home indicator, and the real Android back need a phone.


`tests/browser/responsive-shell.spec.ts` and `responsive-chat.spec.ts` run at 390x844, 844x390, 820x1180 and 1180x820 with touch. Set `SPARK_SHOTS` to a folder to keep screenshots.
