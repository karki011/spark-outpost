# Continuous integration

GitHub Actions runs `.github/workflows/ci.yml` on demand (`workflow_dispatch`, Actions → CI → Run workflow) and, once the repository is public, on every pull request and every push to `main`. While the repository is private, a pull request or push starts a run whose jobs all skip, so it spends no minutes. It runs the same commands a contributor runs locally; nothing in it signs, packages, publishes or deploys. One run per ref: a new push cancels the run it supersedes.

## Jobs

| Job                    | Runner       | What it runs                                                                                                                                                                                                                                                                      |
| ---------------------- | ------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `plan`                 | ubuntu-24.04 | Selects specs once and publishes job inputs and a comparison summary                                                                                                                                                                                                              |
| `web`                  | ubuntu-24.04 | Builds the production app once when browser tests are selected                                                                                                                                                                                                                    |
| `check`                | ubuntu-24.04 | `pnpm check`                                                                                                                                                                                                                                                                      |
| `db (N/3)`             | ubuntu-24.04 | `pnpm test:db --shard=N/3 --maxWorkers=4` against a PostgreSQL 17 container                                                                                                                                                                                                       |
| `browser (N/M)`        | ubuntu-24.04 | `pnpm exec playwright test --shard=N/M --retries=1 --reporter=list,html` over every spec except the `*-perf` specs, against a production build of the web app, one worker per shard                                                                                               |
| `browser (fake-hosts)` | ubuntu-24.04 | the specs that skip without a fake host (`calendar*.spec.ts`, `browser-agent`, `island-ask-calendar`, `island-locked`, `island-recording`, `phone-pair-again`, `shot-order`, `sign-ins`, `sign-in-sites`) with `SPARK_FAKE_CALENDAR=1 SPARK_FAKE_BROWSER=1 SPARK_FAKE_MEETINGS=1` |
| `swift (<helper>)`     | macos-15     | `pnpm desktop:mac-control --test`, `pnpm desktop:calendar --test` and `pnpm desktop:voice --test`: on a manual run, or when a helper changed and the repository is public                                                                                                         |
| `changes`              | ubuntu-24.04 | decides whether a Swift helper changed                                                                                                                                                                                                                                            |
| `ci-ok`                | ubuntu-24.04 | requires every planned job to pass and checks skips against the plan                                                                                                                                                                                                              |

- **Runner image**: the Linux jobs are pinned to `ubuntu-24.04`. On 2026-11-11 `ubuntu-latest` resolved to a 26.04 image on which `apt` could not reach the Ubuntu mirrors, so the setup step failed before any test ran. Move the pin only after a manual run passes on the newer image.
- **Setup** (`.github/actions/setup`): pnpm from `packageManager`, Node from `.nvmrc` with the pnpm store cached, `pnpm install --frozen-lockfile`, and a git identity for tests that commit. `ELECTRON_SKIP_BINARY_DOWNLOAD=1` keeps the Electron binary out of every job. On Linux it also matches what the tests expect from a Mac: zsh as `SHELL`, and unprivileged user namespaces, which Codex's sandbox (bubblewrap) needs and Ubuntu 24.04 restricts by default.
- **Database** (`.github/actions/postgres`): `postgres:17`, pinned by digest, on `127.0.0.1:5432` with the C locale (as `pnpm db:setup` creates it) and `max_connections=300`. `TEST_DATABASE_URL` and `DATABASE_URL` point at `spark_outpost_test` with a throwaway password that exists only in CI. Each shard is its own runner, so it gets its own database and the slot 0 ports.
- **Browser shards** build the web app once with `VITE_SPARK_FEEDBACK_EMAIL=beta-feedback@example.test` and run with `SPARK_WEB_BUILD=1 SPARK_WEB_PREBUILT=1`, as `pnpm test:browser:shards` does. Playwright's Chromium is cached by Playwright version. A spec that fails and then passes on its one retry is reported as flaky in the run, not hidden. On failure each shard uploads `playwright-report/` and `test-results/` (traces and the API and worker logs under `test-results/server-logs/`) as `playwright-report-<job index>`, kept 14 days.
- **Selection**. On pull requests, `scripts/ci-plan.ts` compares the checkout against the event base SHA, counting renames as a deletion and addition. It uses the same path rules and Playwright import discovery as `pnpm test:browser:changed`. Shared paths and unknown app paths select the full suite. Discovery errors fail CI. Pushes to main and manual runs use the full inventory.
- **Capacity**. Allocate one shard per 12 regular files, rounded up and capped at eight, plus a fake-host job only when needed. File count estimates work until we have per-spec timing data. No specs means no build or browser jobs. Shards download the same run's `browser-web` artifact (one day retention). Rerun the whole workflow if it expires.
- **Sidebar comparison**. For a PR touching only `apps/web/src/conversations/chat-row.css` and optionally browser specs, compare the normal selection with the sidebar, thread, shell and additional row consumers in the plan summary. Check both lists and timings before enabling repository variable `SPARK_CI_FOCUSED=true`. Only that exact case then runs the smaller browser list, all web unit tests and selector tests, and skips DB jobs. Static checks always run. Unset the variable to restore baseline coverage.
- **Left out**: the perf specs (`pnpm test:browser:perf`), whose 50 ms task budgets measure the machine; run them locally.
- **macOS only**: a few tests check behaviour that exists only on a Mac and skip elsewhere: Control+D reaching a terminal session, Option-select in the terminal, the zsh login shell start-up and installing an agent from the ACP registry (`agent-install.spec.ts`). `pnpm check` and `pnpm test:browser` on a Mac still run them.

## Windows

`.github/workflows/windows.yml` is a separate workflow for the Windows port (`docs/architecture/WINDOWS_PLAN.md`). It runs by hand, and on a pull request that changes it, its scripts, the Terminal session host, the Cloudflare tunnel runner or the Windows Terminal session pieces (`windows-cli`, `native-hook-command`, `chat-port-windows`). It is not part of `ci-ok`.

On `windows-2025` it runs `scripts/windows-smoke.ts`, which checks:

- the bundled Postgres starts through `apps/desktop/src/postgres.ts`;
- Credential Manager takes secrets of 100 to 5000 characters through `@napi-rs/keyring`;
- `node-pty` runs PowerShell through ConPTY;
- a named pipe echoes;
- the bash command parser loads;
- Git Bash is present;
- the Claude and Codex ACP adapters answer `initialize`.

It then runs the session host tests (`apps/server/src/terminal/session-host`, a real host and a real ConPTY) and the Windows Terminal session tests (an npm shim run directly and in a ConPTY, a batch file through `cmd.exe`, Claude's hook command in Git Bash and Codex's through `cmd /C`, the netstat reader) as a step that fails the job, then the Cloudflare tunnel tests the same way (the runner ends a real process; the pinned Windows `cloudflared` and when the app offers it), and the unit tests with `continue-on-error`, writes the failing files to the job summary through `scripts/vitest-summary.ts`, and uploads `vitest-windows.json` as `windows-unit-report`, kept 14 days. Run the smoke script locally with `pnpm exec tsx scripts/windows-smoke.ts`.

## Minutes

While the repository is private, Actions usage counts against the plan ([GitHub billing](https://docs.github.com/en/billing/reference/product-usage-included)), so CI runs only when started by hand. Standard Linux runners on a private repository have 2 CPUs, which is why the db tests are sharded and the browser specs get one retry. A run uses roughly 150–200 Linux minutes. Once the repository is public, standard runners are free and have 4 CPUs, and the Swift jobs run whenever a helper changes.

## Security

- Every action is pinned to a full commit SHA, with its release tag after it for Dependabot (`.github/dependabot.yml`, weekly).
- The workflow's token is `contents: read`; only `changes` adds `pull-requests: read` to list a pull request's files. Checkouts don't keep the token (`persist-credentials: false`).
- No job reads a repository secret, and there is no `pull_request_target` trigger, so a pull request from a fork runs with a read-only token and no secrets.

## Releases, later

Signing, notarization and publishing stay manual (`docs/architecture/RELEASES.md`). If they move to Actions, they belong in a separate workflow that runs only on a tag or a manual dispatch from `main`, in a protected `release` environment with required reviewers, holding the Developer ID certificate, the notarization credentials and the update feed keys as environment secrets. It would run on macOS and never on a `pull_request` event.

## Run it locally

The jobs map to `pnpm check`, `pnpm test:db`, `pnpm test:browser:shards` and `pnpm desktop:<helper> --test`. Lint the workflow with `actionlint` (`brew install actionlint`).
