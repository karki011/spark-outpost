# AGENTS.md — Spark Outpost

Instructions for humans and coding agents working in Spark Outpost.

## Product and stack

- Build a local-first, provider-agnostic workflow application. Cloud hosting is a future direction, not a reason to add unused infrastructure today.
- Use a pnpm workspace monorepo, TypeScript, React with Vite, and Node.js with Express.
- Use local PostgreSQL with versioned schema migrations. Keep database access in the backend.
- The local web interface comes first. Electron (`apps/desktop`) is the desktop shell; it stays a thin wrapper around the unchanged web app and Node service. A Rust backend is not required.
- Use React state for UI interactions, TanStack Query for cached API data, and AG-UI events for live run updates. Give each piece of state one clear owner.
- Coding agents connect through ACP. CopilotKit is not used; if evaluated later, verify the exact integration license and do not introduce a paid runtime requirement implicitly.

- Feature rules live in `.agents/rules/`, one file per area, and are as binding as this file; like this file they are agent instruction files to Spark. Before changing an area, read its file; when a rule changes, change it there in the same commit, and add a file and a row here for a new area.

| Read                                       | Before changing                                                                                                                              |
| ------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------- |
| `.agents/rules/orchestration.md`           | How a turn runs, delegation instructions, done criteria and proof, run budgets, Jev, messages between chats, approval authority              |
| `.agents/rules/browser.md`                 | The Browser pane, the Browser view, profiles, saved sign-ins, downloads, page permissions or browser history                                 |
| `.agents/rules/mac-control.md`             | How an agent operates other macOS apps                                                                                                       |
| `.agents/rules/privacy-screen.md`          | The privacy screen or its lock                                                                                                               |
| `.agents/rules/voice.md`                   | Push-to-talk, dictation, spoken commands or Speak answers                                                                                    |
| `.agents/rules/calendar.md`                | Calendar sources, meeting nudges, Join, the calendar tools or the Zoom connector                                                             |
| `.agents/rules/trackers.md`                | The Jira, Confluence or ServiceNow connections and their tools                                                                               |
| `.agents/rules/remote-and-hosted.md`       | The remote gateway, route rules, pairing, pushes, Other computers, Hosted Spark or agent tokens                                              |
| `.agents/rules/terminals.md`               | Agent terminals or Terminal sessions                                                                                                         |
| `.agents/rules/threads.md`                 | `spark_threads`, messages between chats, reports, the wrap-up, camp leaders or the Lookout                                                   |
| `.agents/rules/sparks-and-workflows.md`    | Sparks, workflows, triggers, schedules, Before publish, test runs, the builder chat or the Runs tab                                          |
| `.agents/rules/reviews.md`                 | Reviews page reviews, automatic reviews or Your pull requests                                                                                |
| `.agents/rules/island-health-attention.md` | The island, Settings → Health or what counts as Needs you                                                                                    |
| `.agents/rules/ask-spark.md`               | The island assistant, its tools, its actions or When Ask Spark acts                                                                          |
| `.agents/rules/chats.md`                   | Cost handoffs, archiving, no-camp folders, chat dependencies, meeting chats or Find in chat                                                  |
| `.agents/rules/memory.md`                  | The Memory page, About me, what a Spark remembers, the past chats preview, memory suggestions, automatic learning or Suggestions from chats  |
| `.agents/rules/artifacts-and-setup.md`     | `spark_artifact`, share links, meeting shares or `spark_prepare_setup`                                                                       |
| `.agents/rules/agents-and-tools.md`        | Which built-in tools a turn gets, Codex apps, custom agents, MCP sign-in or Code Mode                                                        |
| `.agents/rules/permissions-and-rules.md`   | Agent modes, autonomy levels, the safety floor, push and pull request rules, `gh` rules, PR follow-up, Terminal recording or the rules files |

Read `docs/product/PLAN.md` for product direction and `docs/architecture/PROTOCOL_ALIGNMENT.md` before persistence or agent integration changes. Keep protocol support claims tied to pinned SDK versions and passing contract tests.

## Design principles

- Follow YAGNI, KISS, and DRY: implement what is needed, keep it understandable, and avoid duplicated knowledge.
- Design for today's actual caller. Do not introduce speculative APIs, registries, configuration, or extension systems.
- Abstract around knowledge, side effects, volatility, or a useful test seam that exists today. One caller is enough when the boundary has a concrete purpose.
- Prefer a small meaningful interface over chains of pass-through wrappers.
- Keep decisions pure where practical. Put filesystem, network, process, and clock effects at the edges.
- Make dependencies explicit. Validate external inputs at trust boundaries, including API requests, provider events, tool results, and persisted records.
- Treat agent output and retrieved content as data, not execution authority.
- Prefer clear names, small functions, and explicit control flow over clever or compressed expressions.
- Reduce needless nesting, redundant logic, and pass-through abstractions. Preserve useful boundaries and test seams.

## Organization and duplication

- Organize code by feature and responsibility. Keep related implementation and tests easy to find.
- Keep applications under `apps/`, shared packages under `packages/`, infrastructure under `infra/`, and architecture and decisions under `docs/`.
- Create directories and packages only when they have an actual implementation purpose. Do not scaffold empty abstractions.
- Keep handwritten source and test files at or below 500 lines. Split by coherent responsibility before exceeding the limit; do not compress code to fit.
- Do not manually split generated files, lockfiles, or vendor code to satisfy the source-file limit. Keep them separate from handwritten code.
- When the same UI pattern appears more than twice, extract a shared component. For repeated non-UI behavior, extract a shared function or module.
- Share the repeated behavior or knowledge, not merely similar syntax. Do not combine unrelated behavior into a configurable catch-all component.
- Keep shared code at the narrowest scope that serves its actual callers.
- Frontend code may import shared contracts, but must not import database access, credentials, or provider execution internals.

## Interface conventions

- Follow the design kit in `docs/design/`. Use the shared semantic colors in `apps/web/public/theme.css`; do not hard-code palette colors in feature styles. Load the saved theme before React mounts.
- Follow Apple's Human Interface Guidelines for the Mac app shell (standard menus with **Settings…** ⌘,, View and Format; Apple's keyboard shortcuts never reused for other actions; a Settings window, context menus, panels, trailing inspectors, focus and VoiceOver, Increase Contrast, Reduce Motion, the system appearance by default). The design kit governs content, tokens and type on every surface; where they conflict on the Mac shell, Apple wins. Text is never under 12px; controls are at least 28px on the Mac and 44px on touch; status is an icon plus a word, never colour alone, one meaning per colour (one recorded exception: a chat row in the Camps sidebar shows a mark with the word in its tooltip and the row's accessible description, and the Lookout's table drops the status column, whose group headings name it). See `docs/design/README.md`.
- Buttons and form controls take their height from the shared size classes in `apps/web/src/ui/buttons.css` (`btn xs` 28px, `btn sm` and `field-button`/`inp` 32px, `btn` 40px); feature CSS never sets their height, min-height, line-height or vertical padding (`pnpm check` and `tests/browser/control-sizes.spec.ts` enforce it). Spacing uses the `--space-*` tokens in `apps/web/src/ui/tokens.css`. See `docs/design/BUTTONS.md` and `docs/design/SPACING.md`.
- Keep onboarding and Integrations on the same connection components and query cache. Show only supported connection methods and backend-reported status.
- Every picker of a camp or folder ends with **Add folder…** and **Clone a repository…** from `useAddFolder` (`apps/web/src/projects/`), which opens Spark's own folder browser everywhere, the Mac included (no macOS dialog): it starts next to the newest camp or in Documents, has places, a typed path, keys, **New folder**, camp and git marks, and a line saying how to allow access when macOS refuses a folder; the new camp is selected in place.
- Use shared outline icons, restrained accent colors and visible keyboard focus; preserve mounted conversations when changing appearance.
- Web code reaches the server through the place it is shown under, never a module-level client: `useApi()`, `usePlaceApi(createXApi)` and `usePaneRemote()` in components and hooks, `apiOf(client)` / `apiFor(connectionOf(client), createXApi)` outside React. A call that must stay on this computer pins `apiFor(LOCAL_CONNECTION, createXApi)`. `pnpm check:source` holds the remaining exceptions to `scripts/place-forms-baseline.json` and fails when a count rises; see `docs/architecture/PLACE_SCOPED_CLIENT.md`.
- Two chats can show side by side (split chat, `apps/web/src/chat/split/`): a window- or document-level listener inside a chat acts only while `usePaneFocused()` is true, and a DOM id that ARIA or `getElementById` references inside a chat comes from `usePaneId()`.

## Changes and refactoring

- Make small, coherent changes. Preserve security, data integrity, accessibility, and all requested behavior.
- Refactor only when today's change benefits. Do not broaden a task into unrelated cleanup.
- Preserve observable behavior during refactoring, including errors, side effects, evaluation order, and public contracts, except for the approved behavior change.
- Do not trade readability for fewer lines.
- Preserve mounted UI state, focus, and scroll position during streaming and background refreshes.
- Keep workflow execution independent of the HTTP request or UI connection that observes it. A disconnected progress stream is not a cancellation request.

## No explanatory code comments

- In every mode, add no explanatory code comments, including in tests.
- Do not add docblocks that merely explain implementation.
- Use clear names, small functions, and explicit control flow instead.
- Preserve required license notices and machine-consumed directives. Record any newly required exception and its reason in the completion record.
- Put design rationale in the PR description, completion summary, or appropriate documentation.

## Testing and review

- Test observable behavior and meaningful edge cases. Avoid tests that only mirror the implementation.
- Run checks appropriate to the changed behavior. Report what ran and what remains unverified.
- For execution and persistence changes, cover relevant cancellation, restart recovery, duplicate requests, stale events, and failure cases.
- For UI changes, verify relevant keyboard, focus, accessibility, streaming, and loading behavior.
- Self-review gathers evidence; it is never the final independent verdict.
- Keep provider claims, reviewer opinions, executable checks, and human acceptance distinct. Do not claim independent verification when none occurred.
- Completion records identify the behavior changed, validation evidence, material limitations, and any required comment exception.
- A pull request fills in `.github/PULL_REQUEST_TEMPLATE.md`: what changed, why, visual proof for a UI or behaviour change (before and after, from a seeded demo or a background launch, never real data), testing and risk.

## Repository maintenance

- Keep this file concise and current. Update it when approved conventions change.
- Document runnable development and verification commands as the repository is implemented; do not claim nonexistent commands or checks.
- Keep secrets out of source control, logs, browser bundles, and agent-visible artifacts.

## Commands

- Run `pnpm test:db` for storage changes against an isolated PostgreSQL schema in `TEST_DATABASE_URL` (falls back to `DATABASE_URL`); `pnpm db:setup` writes both to `.local/credentials.env`.
- Run `pnpm check` (format, lint, typecheck, source rules, guide rules, release download links, model cards, unused files and exports via knip, contrast audit, ACP coverage, unit tests) and `pnpm test:browser` for browser behavior. Set `SPARK_WEB_BUILD=1` to run browser specs against a production build of the web app (the map perf spec holds the tree to 50 ms tasks there). Run `pnpm test:browser:packaged` for the `@packaged` specs the way the desktop app runs: the API serves a production build on its own origin and the launch token is added below the page, with no Vite proxy (`SPARK_PACKAGED=1` runs any spec that way). Tag a test `@packaged` when it covers a request path the proxy could hide (bodyless requests, uploads, streams, sockets, downloads). Set `SPARK_FAKE_BROWSER=1` to give the test worker a fake browser host, which the agent flow in `tests/browser/sign-ins.spec.ts` needs.
- Run `pnpm test:live` only when the owner asks: it uses the installed Claude and Codex logins and spends real usage.
- For the inner loop on a branch, run `pnpm test:changed`, `pnpm test:db:changed` and `pnpm test:browser:changed`: they run the tests a change since `main` affects (`--dry-run` on the last two prints the choice and the rule behind it), `pnpm test:browser:perf` runs only the perf specs, and `pnpm test:browser:shards [N]` runs the browser specs in N processes (6 by default), each with its own ports and test database. Every browser run gets an empty temp folder per slot (`/var/tmp/spark-outpost-test-slot<N>`, its `TMPDIR`), removed when the run ends. Before starting, the shard runner stops test servers an earlier run of this checkout left on a slot's ports, and refuses, listing them, when anything else holds them; Ctrl-C stops every shard and its servers. A new browser spec goes in `tests/browser/spec-map.ts` or the unit tests fail. Before merging to `main` and before a release, run `pnpm check` and the changed-test commands above; run the full `pnpm test:db` and `pnpm test:browser` only when the owner asks.
- Run `pnpm db:setup` once for the isolated native macOS PostgreSQL cluster, then `pnpm db:up`, `pnpm db:migrate` and `pnpm dev`. Stop only this cluster with `pnpm db:stop`; preserve `.local` data and ignored credentials. See `infra/local/README.md`.
- The user guide lives in `docs/guide/` (Markdown with frontmatter; see its README for audiences, page types and word caps). The app bundles it into Docs and agents read it with `spark_docs`. A change to a UI label, setting, card, Spark tool, agent mode, protected path or what leaves the computer updates the page that documents it in the same commit, and every user-visible change adds one new file to `docs/guide/whats-new/` (`YYYY-MM-DD-short-name.md` with a `change:` line and an optional `do:` line; the What's new page is built from these files, so never add rows to `docs/guide/whats-new.md`). There is no redirect for a renamed page or heading: update every link to it in the same commit. Run `pnpm check:docs` (part of `pnpm check`), which fails on a link to a page or heading that does not exist, for frontmatter, word caps, links, images, reference coverage of Spark tools and Settings sections, and `spark_docs` limits. Run `pnpm docs:screenshots` to regenerate the light and dark screenshots and the website's app pictures (`apps/site/public/app.png` and `app-phone.png`) from a seeded demo test database (`tests/browser/docs-shots*.spec.ts`).
- Run `pnpm exec tsx scripts/spark-tool-budget.ts` to print the size of the Spark tool list a session is sent (plain chat, linked project with GitHub, everything connected, and each as Ask Spark); `apps/server/test/spark-tool-budget.test.ts` caps the plain-chat case.
- Run `pnpm desktop:dev` for the Electron shell (dev channel, own data folder and bundled Postgres); see `docs/architecture/ELECTRON_PLAN.md`.
- Run `pnpm desktop:dev-app [--data <dir>] [--port <n> | --debug] [--background] [--app-dir <checkout>]` to run the dev app in one Developer ID signed shell, **Spark Outpost Dev** (`.local/dev-app/` in the main checkout, shared by worktrees), so macOS permissions are granted once; the debug port is off unless `--port` or `--debug` is given, since it lets any local process use those permissions; see `docs/architecture/ELECTRON_PLAN.md`.
- An app an agent or a script starts never takes the screen from the user: set `SPARK_BACKGROUND_LAUNCH=1` (`pnpm desktop:dev`, or `--background` on `pnpm desktop:dev-app`, which also opens it behind the front app). The app then keeps its Dock icon hidden, shows and focuses no window (`apps/desktop/src/background-launch.ts` stops `show`, `showInactive`, `focus` and `moveTop` on every `BrowserWindow`), never brings itself forward, and a second copy started this way does not bring the first one forward. Give it its own `SPARK_APP_DATA` (or `--data`) so it never meets the user's running app, and look at it through the debug port (a screenshot over CDP), never by showing it. Browser specs already run headless; never pass `--headed` or `--ui` on the user's desktop. A check that needs real focus or a visible window runs only when the owner asks. See `docs/architecture/ELECTRON_PLAN.md`.
- Run `pnpm desktop:mac-control` to build the Swift Mac control helper into `.local/mac-control/<arch>/` (`--arch all` for both, `--test` runs its Swift tests with a fake Accessibility tree first); it needs the Xcode toolchain, and from source Mac control reports the helper missing until it is built.
- Run `pnpm desktop:voice` to build the Swift voice helper with transcribe.cpp (static, from a sha256-pinned source tarball) and the pinned Silero VAD model into `.local/voice/<arch>/` (`--arch all` for both, `--test` runs its Swift tests first); it needs the Xcode toolchain and cmake (`CMAKE` names it when it is not on `PATH`). `SPARK_FAKE_VOICE=1` gives a dev app a fake helper, and `SPARK_VOICE_FILE_INPUT=1` lets a dev app send a WAV path instead of the microphone.
- Run `pnpm desktop:calendar` to build the Swift calendar helper and its dev-only seed tool into `.local/calendar/<arch>/` (`--arch all` for both, `--test` runs its Swift tests over a fake store first); it needs the Xcode toolchain, and from source Calendar reports the helper missing until it is built. A dev app started with `SPARK_CALENDAR_SEED=seed` (or `remove`) and `SPARK_CALENDAR_SEED_STATE=<file>` creates (or deletes, by identifier) the throwaway **Spark Test** and **Spark Test Family** calendars on the On My Mac source (`SPARK_CALENDAR_SEED_ONE=<minutes>` seeds a single Zoom meeting that many minutes out instead); packaging never stages the seed tool. `SPARK_FAKE_CALENDAR=1` gives the browser specs a fake calendar host, in the API and in the chat worker for agent calendar tools (beside the fake browser host when both are set).
- Run `pnpm desktop:no-activate` to build the Node-API addon that keeps the island and meeting cards from bringing Spark forward when clicked into `.local/no-activate/<arch>/no-activate.node` (`--arch all` for both); it needs the Xcode toolchain and the Node-API headers of the Node that runs it. From source without it, clicks on those windows make Spark the front app and the log says so once; `pnpm desktop:package` builds, stages and signs it.
- Run `pnpm desktop:win-helper` on Windows to build the Windows helper (`spark-win-helper.exe`, C# published with .NET Native AOT for x64) into `.local/win-helper/x64/` (`--test` runs its xunit tests first); it needs the .NET 8 SDK or newer and refuses elsewhere. From source without it, Windows Hello is unavailable and the log says so once; `pnpm desktop:package --platform win` stages it when built. See `docs/architecture/WINDOWS_HELPER.md`.
- Run `pnpm desktop:win-setup` on Windows to build the setup window (`spark-setup.exe`, C# WPF on .NET Framework 4.7.2) into `.local/win-setup/x64/` (`--test` runs its xunit tests and renders every screen to `--screenshots <dir>`, failing when the layout shifts); it needs the .NET 8 SDK or newer and refuses elsewhere. When built, `pnpm desktop:package --platform win` also writes `Spark-Outpost-<version>-windows-alpha-x64-setup.exe`. See `docs/architecture/WINDOWS_PLAN.md`.
- Run `pnpm desktop:cloudflared` to download Cloudflare's `cloudflared` (a pinned release, checked by sha256) into `.local/cloudflared/<arch>/` (`--arch all` for both; `--platform win`, the default on Windows, fetches the Windows x64 `cloudflared.exe` into `.local/cloudflared/win-x64/`); from source without it, **Set it up with Cloudflare** is not offered (`SPARK_CLOUDFLARED_BIN` names another copy for a dev app).
- Run `pnpm desktop:tmux` to build the tmux that Terminal sessions run under into `.local/tmux/<arch>/` (`--arch all` for both); from source, sessions run without it until it is built. Tests that need it are skipped when it is absent.
- Run `pnpm --filter site dev` for the marketing website in `apps/site` (Vite, an illustrated interactive homepage, features and Security pages, static pages; `pnpm --filter site build` writes `apps/site/dist`, `pnpm --filter site preview` serves it on `127.0.0.1`). A claim on the site is checked against `docs/product/WEBSITE_FEATURE_CHECK.md`. Its changelog page is built from `apps/desktop/CHANGELOG.md` and its Mac download buttons point at the newest stable version's dmgs, named from that changelog, with beta links to the `latest` dmgs on the update feed. `pnpm --filter site run deploy` builds it and publishes it to `https://sparkoutpost.dev` (the Cloudflare Worker `spark-outpost` in `apps/site/wrangler.toml`, static files only; it needs a `wrangler` sign-in). Never deploy it without user authorization.
- Run `pnpm desktop:package` for an unsigned local build in `apps/desktop/release/` and `pnpm desktop:e2e-update` for the local update check; releases, signing and the update feed are in `docs/architecture/RELEASES.md`. Never publish a build without user authorization.
- CI (`.github/workflows/ci.yml`, see `docs/architecture/CI.md`) runs only by hand (`workflow_dispatch`) while the repository is private, and on every pull request and push to `main` once it is public, on `ubuntu-24.04` (pinned on 2026-11-11, after `ubuntu-latest` moved to an image whose setup step could not reach the package mirrors): `pnpm check`, `pnpm test:db` in three shards against PostgreSQL 17, the browser specs except the perf specs in up to eight `playwright test --shard=N/M` jobs plus an optional job for the specs that need `SPARK_FAKE_CALENDAR=1` or `SPARK_FAKE_BROWSER=1` (a pull request uses `scripts/ci-plan.ts` with the shared browser selector described in `docs/architecture/CI.md`; `main` and manual runs run them all); the Swift helper tests (`pnpm desktop:<helper> --test`) run on macOS only on a manual run or, once the repository is public, when a helper changed. `ci-ok` sums up every job. Pin every action to a full commit SHA with its tag after it, keep `permissions:` read-only, never use `pull_request_target`, and give pull request jobs no secrets. Run `actionlint` after changing a workflow. `.github/workflows/windows.yml` runs the Windows smoke checks and unit tests by hand and on pull requests that change it, outside `ci-ok` (see `docs/architecture/WINDOWS_PLAN.md`). A test of macOS-only behaviour skips with `process.platform !== 'darwin'` and its reason.
- Run `docker compose -f infra/hosted/compose.yaml up --build --wait` (with `SPARK_DB_PASSWORD`, `SPARK_SECRET_FILE_KEY`, `SPARK_PUBLIC_URL`, `OIDC_ISSUER`, `OIDC_CLIENT_ID` and `SPARK_ADMIN_EMAILS` set) for the headless Linux server: the API and worker in one container beside PostgreSQL 17, secrets in an encrypted file (`SECRET_STORE=file`, `SECRET_FILE`, `SECRET_FILE_KEY`), in the `hosted` deployment mode (`SPARK_DEPLOYMENT=hosted`, the only mode in which `API_HOST` may be other than `127.0.0.1`): OIDC sign-in, server-side sessions, every route but health and sign-in refused without one, and signed-in people limited to the Spark Run routes (`apps/server/src/hosted/`); compose publishes it on the host's `127.0.0.1` for a TLS reverse proxy; see `infra/hosted/README.md`. `.github/workflows/hosted.yml` builds and starts it, checks that it refuses requests without a session and checks the secret file across a restart, by hand and on pull requests that change `infra/hosted/**`, outside `ci-ok`.
- Do not create or publish a remote repository, push, or deploy without user authorization.
