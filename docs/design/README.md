# Spark Outpost design kit

## What's inside

- `mockup/spark-outpost-mockup.html`: the full interactive prototype. It has onboarding, Home, Chats, Tickets, Settings, themes, the Blob Scout logo, and the provider mascots. Open it in any browser. It needs internet only for the Geist font; without it, it falls back to your system font.
- `mockup/BLOBATAR-LICENSE.txt`: MIT license for blobatar 2.7.0, which is bundled into the mockup for the provider and user mascots.
- `logo/`: Blob Scout logo files.
  - `blob-scout-mark.svg`: full color
  - `blob-scout-app-icon.svg`: 1024 × 1024 app icon
  - `blob-scout-favicon.svg`: browser tab, with a thicker antenna for small sizes
  - `blob-scout-mark-black.svg`, `blob-scout-mark-white.svg`: one color, with the eyes cut out
  - `blob-scout-lockup-dark.svg`, `blob-scout-lockup-light.svg`: mark with the "spark outpost" wordmark
  - `blob-scout-logo-guide.html`: the logo guide, with moods, colors, and usage rules
  - `outpost-mark*.svg`: the secondary Outpost mark (a fort plan with an ember), full colour for dark and light, a small cut, and one colour
  - `README.md`: the logo rules: which mark goes where, the fixed colours, clear space, sizes and what not to do
- `tickets/`: the Tickets + Home-brief reference plan (`TICKETS_SCREEN_PLAN.md`) and its two mockups, `tickets-mockup-inbox.html` and `home-brief-mockup.html`.
- `map/`: the Project Map design target. `project-map-mockup.html` is the mockup, built by `build-map-data.mjs` and loaded by `tests/browser/map-fixture.ts`. To compare the app with it, run `tests/browser/project-map.spec.ts` with `SPARK_SHOTS` set to an output folder.
- `mocks/calendar-mock.html`: the Calendar design mock in the real app shell (sample data only): Today with the day shape, a clickable week, a merged and filterable timeline, Protect this free block, Join and ⌘J, meeting prep; Home's Upcoming card; the island nudge and capture line; an agent's edit and floor cards in a chat; the Calendar card in Connections → Connectors with first run; the calendar settings in Mac → Notifications; and every empty and error state from the Mock state bar. The design is in `docs/architecture/CALENDAR.md`. Address options: `?theme=dark`, `?view=home`, `chats` or `settings`, `?pane=notifications`, `?state=quiet`, `connect`, `denied`, `none`, `helper` or `web`, `?day=13`, `?time=565` (minutes after midnight), `?island=open`, `?select=standup`, `?protect=1`.
- `ux/spark-outpost-ux-flow.md`: the UX flow and interaction spec (still-general sections only; see the note in that file for screens it no longer covers).
- `ACCESSIBILITY.md`: the WCAG 2.2 AA colour, typography, focus, target and motion rules, and how `pnpm a11y:contrast` checks them.
- `RESPONSIVE.md`: the phone, tablet and touch queries, and where each lives.
- `SPACING.md`: the proposed 4px spacing scale and tokens, an audit of the spacing the app uses today, and before-and-after screenshots (`spacing/`) of adopting it.
- `TRENDS_2026.md`: the 2026 UI trends checked against Spark, with mocks (`trends/`) of trust states on a turn and chips in the prompt bar.
- `BUTTONS.md`: button guidelines from Apple, Material, WCAG, Carbon, Red Hat, NN/g and Atlassian, a measurement of the app's buttons (`buttons/`) and the proposed three sizes.
- `CORNERS_AND_SHADOWS.md`: corner-radius and shadow guidance from five sources, an audit of the app's corners and shadows, and a proposed radius and elevation scale.
- `accessibility-report.html`: per-theme contrast ratios before and after the AA pass, with swatches and pass/fail status.

Screenshots of shipped features (buttons, connectors, GitHub, inputs, MCP, models, reset, settings, Spark, Home, Tickets, etc.) were removed from this folder because they went stale. Regenerate them from the `*-shots` Playwright specs (`tests/browser/home-shots.spec.ts`, `tests/browser/spark-shots.spec.ts`) with `SPARK_SHOTS` set to an output folder.

## Apple's guidelines and this kit

The Mac app shell follows Apple's [Human Interface Guidelines](https://developer.apple.com/design/human-interface-guidelines): the app and standard menus (**Settings…** ⌘,, View, Format), standard keyboard shortcuts (never reusing Apple's for another action), a Settings window, context menus, panels and HUDs, inspectors on the trailing edge, focus and VoiceOver, Increase Contrast, Reduce Motion, and the system appearance by default.

This kit (this folder and `apps/web/public/theme.css`) governs content, tokens and type, shared by the Mac app, the browser and the phone. Where the two conflict on the Mac shell, Apple wins.

For every surface:

- Text is never under 12px.
- A hint never restates its label or value; the ⓘ holds ranges and edge cases.
- Controls are at least 28px on the Mac and 44px on touch. This is stricter than the 24px WCAG minimum the chat-screen browser test enforces ([ACCESSIBILITY.md](ACCESSIBILITY.md#focus-and-targets)).
- Buttons and form controls use the shared sizes (28, 32 or 40px) from their size class, never a height or vertical padding set in feature CSS; spacing uses the `--space-*` tokens. See [BUTTONS.md](BUTTONS.md) and [SPACING.md](SPACING.md).
- Status is an icon plus a word, never colour alone, and each colour has one meaning. One exception, by the owner's choice (December 2026): every chat row in the Camps sidebar, thread rows included, shows its status as a mark with no visible word, so a chat is one line; the Lookout's table drops the status column altogether, because its rows are grouped under a heading that already names the status. It holds only while every state has its own shape (`!` needs you, a filled dot working, a ringed dot ready for review, two bars held, a check done, a cross stopped, a flag flagged, an empty ring quiet; `apps/web/src/ui/status-marks.tsx`), and the full status sentence is in the row's tooltip and its accessible description. Roll-ups, tooltips and every other surface keep the words. A second exception, by the owner's choice (December 2026): on GitHub page pull request rows, a calm state (checks running, a review word, draft) is a muted word with no icon, so only what needs the user stands out; a state that needs the user (failing checks, conflict, changes requested, review failed) keeps a dot and a word, and the pull request's detail panel keeps its icons.
- Corners are squircles: `app/base.css` sets `corner-shape: squircle` on every element, and every circle or pill (`border-radius: 50%` or `999px`) adds `corner-shape: round` beside it. Browsers without `corner-shape` keep plain round corners.

Decided where Apple and the kit differ (the owner's Apple review, October 2026):

- The app themes become tints over light and dark, and **Automatic** (follow the system) is the default.
- Inter is the shared content and interface font; Geist Mono stays for code. Both ship locally with the app. Use regular weight for reading, medium for labels and semibold for headings.
- The 12px floor stays, above Apple's own 10pt minimum.
- Sentence case in the web UI; title case in native menus. A small heading over a group of rows uses the shared `.section-label` (12.5px, semibold, `--muted`, no tracking). `pnpm check` refuses `text-transform: uppercase` except on the two calendar date tiles' month (`scripts/uppercase-labels.ts`).

## Tips

- The mockup saves your onboarding and theme in the browser. To see onboarding again, use Settings, then Profile, then Replay onboarding.
- To see the error states, paste an API key containing "bad", or try Codex's local CLI (it fails the first time).
- The lockup SVGs set the wordmark as live text in Bricolage Grotesque. Convert it to outlines in Figma or Illustrator before sharing widely.
- The UX spec uses Mermaid diagrams. They render on GitHub and in most Markdown viewers.

## Colors

- Glacier `#2BB39A`
- Spark `#F2B54A`
- Eyes and icon background `#0C0F12`
