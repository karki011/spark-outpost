# UI trends 2026

Status: research note (2026-11-29). Source: [UI Design Trends 2026: 11 Patterns Worth Building Now](https://www.gleamstudio.design/blog-post/ui-design-trends-2026), Waris Hussain, Gleam Studio, 6 October 2026. Claims the article attributes to Apple, Google, Nielsen Norman Group and WCAG are its own and were not checked against those sources.

The article covers components and interactions, not layout. Its test for any trend: does it remove a step, does it run smoothly on a three-year-old phone, and will it still make sense in 18 months. Pick three or four that fit.

"Spark today" counts files on `origin/main` (`5d3a81a72`) in `apps/web`.

| # | Trend | Spark today | Verdict |
| --- | --- | --- | --- |
| 1 | Prompt bar: an "Ask anything" input with 3–5 suggested-action chips, a loading state and a shortcut | The box and `/` commands on Home and New chat; no chips | **Adopt** |
| 2 | Trust states for AI output: source row, "may be wrong" label, an undo that works, a failure card with a manual path | Audit, Changes kept, **Hidden** chips, a failed-turn line; no undo on the turn | **Adopt first** |
| 3 | Liquid glass: translucent floating bars, 60–75% opacity, 12–20px blur | `backdrop-filter` in 4 files, 3–10px | Skip: Apple governs the Mac shell; glass over dense text fails contrast |
| 4 | Progressive blur: stacked layers ramping the blur | None | Skip: GPU cost on long lists; a fade gradient does the job |
| 5 | Expressive shapes: pill button groups, a larger primary action, corners that morph on press | Squircles and segmented pills | Done; the article itself says skip for dense tools |
| 6 | Physics motion as feedback: 150–250ms, springs only for user-moved things | Springs in 4 files, `prefers-reduced-motion` in 123 | Aligned |
| 7 | View transitions: the clicked element moves into its new place | `startViewTransition` in 1 file, no `view-transition-name` | Consider, under 300ms, only where data is already loaded |
| 8 | Command palette | Command bar (⌘T, ⌘L), the island | Done; check recents and visible shortcuts |
| 9 | Dark-first tokens: elevation by lighter surfaces, borders one step brighter, desaturated accents | Light and dark per tint, system appearance by default | Keep the system default; audit dark elevation against these rules |
| 10 | Variable type as interaction: weight or width changes on hover | None | Skip: layout shift in dense lists |
| 11 | Accessibility-first states: focus, error, disabled, loading, empty, success designed up front | `:focus-visible` in 130 files, skeletons in 12, the AA pass in `ACCESSIBILITY.md` | Done in spirit; make every empty and error state name the next action |

## Adopt first: trust states on a turn

One turn footer, built as variants of one component, so every agent reply that changed something shows where it came from and how to reverse it.

- **Source row**: what the turn read that Spark counts as untrusted (a page, a ticket, Slack), using the send flag's existing record. Names only, never content.
- **Undo**: **Undo these changes** restores the files from the turn's Changes kept record when the chat's branch has not moved since and each file still matches what the turn left; a file edited since the turn stays as it is and is named. Otherwise it is disabled with the reason. It never touches a push or a pull request.
- **Failure card**: a failed turn names what failed and offers the manual path (Retry, Open the file, Open the terminal) instead of only a status line.
- No confidence label: Spark has no honest confidence number to show, and an invented one would undercut the point.

![Trust states mock](trends/trust-states.png)

## Adopt: chips in the prompt bar

Three to five chips under the Home and New chat box, built from what Spark already knows: the chat that needs you, a ticket assigned to you, the pull request that turned clean, a meeting about to start. A chip prefills the box and never sends. No chips when nothing applies; never generic examples.

![Prompt bar chips mock](trends/prompt-chips.png)

Both should use the `--space-*` tokens in `ui/tokens.css` ([SPACING.md](SPACING.md)).

## Looking at 2027

Source: [UI/UX design trends 2027](https://uiux.studio/blog/ui-ux-design-trends-2027), UIUX Studio editorial team (an agency blog; no date shown). Its six trends are mostly about working with AI, not looks:

| Trend | What it says | Spark today |
| --- | --- | --- |
| Agentic interfaces | Hand a task to an agent and supervise it: goals, plan previews, approvals of key steps, activity logs, undo | This is Spark's core: modes, approval cards, the audit, plans. Undo on a turn is the gap (trust states above) |
| Generative UI | Screens assembled at runtime from a component library | Artifacts and MCP Apps resource links; no runtime-built Spark screens |
| AI-ready design systems | Tokens, components and written rules that AI tools can read | This folder plus `AGENTS.md`; the new `--space-*` and `--control-*` tokens and the size check move it forward |
| Conversation and voice beside screens | Ask in words, get an adjustable visual result | Chat, Ask Spark and Voice already open prefilled screens rather than acting blind |
| Accessibility by law | The European Accessibility Act applies from 28 June 2025 | WCAG 2.2 AA pass and checks in `ACCESSIBILITY.md` |
| Calmer interfaces | Show what needs attention, explain why, hide the rest | The attention state (Needs you versus updates) and the island |

Its style notes match the direction here: one strong accent, motion that explains change, light and dark treated as equals. Its warnings: no chat bolted on where it isn't needed, no fully autonomous agents for high-risk tasks.
