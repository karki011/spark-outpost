# Custom agents

> **Status: designed (December 11, 2026); all four steps of the build order are built (December 21, 2026).** Section 6 records how installs work and where the build differs from the first design. Not proven on a real Mac yet: that an agent Spark downloaded starts without a quarantine mark (section 6). **Found on this Mac** reads the registry index and matches program names; it runs nothing. The approved mock is `docs/design/mocks/custom-acp-agents-mock.html` (PNGs beside it). Where the mock and this document differ, this document wins. The research behind it compared routes for open-weight models (Claude CLI with a translator, Codex with a Bedrock provider, other ACP agents) and found 47 agents in the public ACP registry.

## 1. What it is

A **custom agent** is any coding agent that speaks the Agent Client Protocol, added by the user in Settings → AI providers. It is added either from the public ACP registry or as the user's own command. Spark starts the agent's own program over stdio and runs the chat through it, the same pipeline as Claude and Codex, without their agent-specific hardening.

| Word         | Meaning                                                                                                   |
| ------------ | --------------------------------------------------------------------------------------------------------- |
| Custom agent | A saved ACP agent: name, icon, command, arguments, environment, and its source and version.               |
| Registry     | The public index at `cdn.agentclientprotocol.com/registry/v1/latest/registry.json` (Apache-2.0).          |
| Install      | Spark downloads a registry entry's macOS build, checks its sha256 and keeps it in its data folder.        |
| Gated agent  | Claude, Codex, Z.ai or a Custom endpoint: agents whose permissions Spark enforces. A custom agent is not. |

### Owner decisions

- Custom agents use the same tiles and detail view as the other providers, in a new **Agents** group.
- Onboarding fills in everything it can. From the registry, the user's only actions are **Install**, the confirm, and signing in to the agent.
- An installed version is kept until the user chooses **Update**. Spark never updates an agent on its own.
- A custom agent is never used for a role that needs read-only or gated behaviour (section 5).

## 2. What the user sees

- **AI providers** shows an **Agents** group between Connected and Not connected. Each saved agent is a tile with its status (Connected · ACP agent, Needs sign-in, Missing file), model, version and **Not reviewed by Spark**. The group ends with **Add an agent**.
- **Add an agent** opens the detail view with **How to connect** offering two choices:
  - **From the registry** (the default): search, then rows showing name, icon, maker, version, license and how the entry installs. **Install…** opens an inline confirm showing the address, size, sha256, where it is saved and what runs. Entries Spark can't install say why ("Needs Python (uvx)", "No checksum").
  - **Your own command**: **Found on this Mac** lists programs whose names match registry entries, found in the login PATH, Homebrew, `~/.local/bin`, the npm global folder and `~/.bun/bin` by name only, never by running them. **Use** fills every field from the matching entry. The fields are **Command** (with **Choose file…**), **Arguments** and **Environment** (optional).
- **Test** runs `initialize` and a probe session and says what it found or why it failed, in plain words: not found, can't run, or started but didn't speak ACP ("often a missing `acp` argument"). When the agent needs sign-in, **Log in to <agent>** opens its own login in a Spark terminal tab.
- **Defaults for new chats** lists the model, mode and effort the agent advertises, preset to its current values.
- **Version** (registry installs) shows the installed and newest versions with **Update…**, and **Reinstall** when the file is missing.
- **The composer** offers custom agents in the agent picker, with model, effort and mode chips and a **Not reviewed by Spark** tag. There is no Ask or Plan choice.

## 3. Storage

- **Provider id:** one provider id, `acp`, plus `acpAgentId` wherever a provider is carried: chat settings and drafts, `profiles` (`default_acp_agent_id`), per-agent defaults, the session hash and teammates. Every `Record<ProviderId, …>` stays closed.
- **Table:** `custom_agents` holds id, name, source (`registry` or `command`), registry id, version, sha256, command, args, non-secret env, icon (PNG ≤ 64 KiB), install folder, last probe (models, modes, effort, auth), last test (its problem and message, the one source of what Settings says about it), update available or why a newer version isn't offered, defaults, and for a registry agent the install plan, signing team and time of the last update check.
- **Install tables:** `agent_installs` holds each install, update and reinstall as a durable row (section 6). `agent_version_pins` holds the sha256 of every version Spark installed, and outlives the agent. `acp_registry_cache` holds the last registry index, so a restart does not fetch it again within a day.
- **Secrets:** environment values that look like secrets live in the keychain as `acp-agent:<id>`.
- **Install folder:** `<data>/<channel>/agents/<registry-id>/<version>/`. It survives restarts and app updates. A source checkout adds its API port to `agents`, so two checkouts never tidy each other's folders. Downloads in progress are in `agents/.staging/<install-id>/`.
- **Removing an agent:** the profile default resets to the first gated agent, Sparks that named it go back to Default, and an open chat shows "<name> was removed. Pick another agent." Chat history is kept.

## 4. Running a turn

```
chat (provider acp, agent K) → worker
  spawn  K.command K.args  (env: inherited + K.env + keychain values)
  initialize            → capabilities, authMethods, agentInfo
  session/new | resume | load   cwd, additionalDirectories*, mcpServers*
  session/set_config_option     by category: model, thought_level, mode
  session/prompt  ← session/update (text, steps, tool calls, usage)
                  ← session/request_permission → a Spark card
```

- **Optional fields:** `additionalDirectories` is sent only if advertised. Spark's MCP servers are sent only as `mcpCapabilities` allow (stdio with an absolute command; HTTP only if advertised).
- **Resume:** Spark uses `session/resume` when advertised. If not, it uses `session/load` when `loadSession` is advertised, and drops replayed updates it already holds. If neither is advertised, it starts a fresh session with the saved history, as `agents/acp/session-open.ts` does today. The full directory and MCP lists are sent again every time.
- **Options:** options are found by `category`, never by id (Kiro's `effortLevel`, OpenCode's `effort`), falling back to `modes`.
- **Sign-in:** `terminal` auth runs the agent's own command with the given arguments and environment in a Spark terminal tab, then reconnects. `agent` auth calls `authenticate`. Spark advertises terminal sign-in (`auth.terminal`) when it tests a custom agent, because an agent may offer `terminal` methods only then. `POST /api/custom-agents/:id/authenticate` starts the agent, calls `authenticate`, waits up to 5 minutes while the agent opens its own browser page, then starts it again to prove the sign-in was kept. A second request replaces the first, and **Cancel** ends it.
- **Turn kind:** every chat turn is a Do turn. The agent's modes have unknown posture.
- **Stop:** Stop sends `session/cancel` and answers every pending permission request `cancelled`.

## 5. Safety

Spark can't see inside a custom agent's permissions, so it treats the agent the way it treats Bypass permissions.

- **Recording:** every tool call the agent made without a permission request is recorded as ran without review. Spark raises observed-rail flags where it can read the command from the tool call.
- **Permission cards:** the agent's permission requests become ordinary cards. Spark answers with the original `optionId` of an offered `allow_once` or `reject_once` option. It never turns a persistent option into a one-time grant, and never sends `allow_always`, so no grant outlives the card. A request that offers only `allow_always` or `reject_always` is answered `cancelled`. Its card says the agent only offered to remember the answer, so Spark declined, and the user can allow it in the agent's own settings. Spark's own **Always allow in this camp** on a command card still works: Spark keeps that rule itself and answers each later matching request with the agent's once option, so the user can see and remove it in Spark.
- **Spark's own tools:** every Spark tool that acts or sends asks with a card, whatever the agent's mode, because Spark can gate these.
  - Withheld entirely: `spark_threads`, `spark_stop_chat`, `spark_rules_edit`, `spark_plugins_edit`, `spark_crew_edit`, `spark_create_spark`, `spark_update_spark`, `spark_workflow`, Mac control and `spark_browser_sign_in`.
- **No Ask or Plan:** a custom-agent chat has no Ask or Plan. Every turn is Do, Spark never switches the agent into a read-only or Plan mode, and `/plan` starts no plan turn. A read-only answer comes from a gated agent's chat or Ask Spark.
- **Roles that never use a custom agent.** One helper, `isGatedProvider`, decides every one of these. Each falls back to a gated agent. When none is connected, a role the user started shows "<role> needs Claude, Codex, Z.ai or a Custom endpoint" with **Open AI providers**, and a background run (suggestions, the digest, the recap) doesn't run:
  - Ask Spark
  - Reviews page reviews, workflow and Spark steps, Before publish, Spark "Default" inheritance. A workflow file may name a custom agent (`agent.provider: 'acp'`); the editor lists it disabled, and a step naming one fails with the reason instead of falling back
  - threads, PR follow-up rounds (a custom-agent chat's round runs on a gated agent; `pr-follow-up/deps.ts` `sendRoundMessage` resolves through the helper), composer polish, suggestions from chats, meeting chats and notes, the digest
- **Agents' own folder trust:** some agents hold back modes or project config in a folder they don't trust (a sweep of the 47 registry agents, 2026-12-11: Gemini refuses Auto Edit and YOLO and starts no MCP servers, Spark's included; IBM Bob opens no session). Spark trusts project folders for an agent by default (the user's decision, 2026-12-11), only for Spark's run and only through the agent's own per-run switch, never by writing the agent's files:
  - `custom_agents.trust_project_folders` (on for a new agent) adds, at launch, the recipe in `custom-agents/folder-trust.ts` when the command's name or npx package matches: Gemini `GEMINI_CLI_TRUST_WORKSPACE=true`, IBM Bob `--trust`, Kimi Code `KIMI_CODE_TRUST_WORKSPACE=1`. A value the user set for the same variable wins. Any other agent is launched unchanged.
  - The detail view shows **Trust project folders in <agent>** for an agent with a recipe, on, with one line: "Lets <agent> use all its modes and tools in your projects. It then also loads each project's own settings."
  - Not yet: Mistral Vibe and Kimchi trust a session through an ACP call after `session/new` (`_trust/decision`, `_kimchi.dev/set_project_trust`), and Copilot, Cursor and Devin have flags whose ACP behaviour is undocumented. Each needs a live test first. VT Code saves trust to its own config when an ACP session starts, which Spark can't prevent.
  - When an agent still refuses a mode in an untrusted folder, Spark shows the agent's own reason and one line saying to trust the folder in that agent.
- **Defaults:** a custom agent may be the default for new chats, and onboarding accepts one as the first provider.
- **Publishing:** two separate rules, one per mechanism, the same at every level and for every user message:
  - **Spark's publish tools:** `spark_push` and `spark_pull_request` always ask with a card in a custom-agent chat.
  - **The publish prompt** (the follow-up message Spark sends the agent after its reply at Full auto → PR or on request, telling it to push and open the pull request) is never sent in a custom-agent chat, because Spark can't gate a push the agent runs with its own `git`. Full auto → PR therefore keeps changes like Automatic. To publish, the user asks, and Spark's tools show their card.
  - A push the agent runs itself anyway is recorded as ran without review and flagged when a rail is set.
  - Publish rules for gated agents are unchanged.
- **Routes:** every custom-agent route is `never` in `remote/never-routes.ts`, so it is Mac only. The hosted deployment has no custom agents.

## 6. Registry and installs

- **When Spark fetches:** Spark fetches the registry only when **Add an agent** is open or a registry-installed agent exists. It schema-checks the index, caches it, and refreshes it at most daily. Users who don't use this never contact it.
- **Binary entries:** Spark installs only the macOS build that matches the Mac's arch, and only when the entry has a sha256.
  - The download is HTTPS only, written to a `.partial` file and checked by size and sha256 before it is renamed.
  - Unpacking uses `tar` or `unzip` into a temp folder, refusing paths that escape it, then moves the result into place and marks the command executable.
  - **Trust model:** the sha256 comes from the same index and CDN as the binary. It detects a corrupt or partial download, not a compromised registry or vendor release. Trust rests on the ACP registry and the agent's vendor, as with `npm install` or `brew install`.
    - Spark records the installed version's sha256 and refuses an index that later lists a different sha256 for that same version, so a rewritten past release is caught.
    - The confirm shows the full hash with **Copy**, and names the vendor's download host.
    - When the executable is code-signed, Spark shows the signing team from `codesign -dv` (information only). Nothing is known before the download, so a first confirm can't show it; it appears after the install and in later confirms.
  - **No quarantine mark:** Spark starts the agent as a child process, not through Finder or LaunchServices, so Gatekeeper's first-open check would not run for it anyway. A quarantined unsigned CLI could instead be blocked with no prompt. The residual risk is the same as a CLI the user installs by hand. A real-Mac test confirms the unquarantined download runs, and that a quarantined copy behaves as described.
- **npx and uvx entries:** offered only when `npx` or `uvx` is on the login PATH. They are pinned as `pkg@version` and launched with `npx -y` or `uvx`, and a version npm would read as a file name (`1.0.0-x.tgz`) is refused. Spark starts them in an empty folder of their own, never in the project: npm prefers a package, a `.npmrc` and even a `node` found in the folder it starts in, so a cloned repository could replace the agent. The agent gets the project folder through ACP (`cwd`), which it must use wherever it was started. Their confirm says the package runs from npm's or PyPI's servers each time and is not checked by Spark. An entry whose environment could point the package or its runner elsewhere (`npm_config_*`, `UV_*`, `PIP_*`, `NODE_OPTIONS`, `PATH`) is refused, so the confirm stays true.
- **Icons:** fetched once and converted to a 96-pixel PNG by the web app, as for remote Spark icons. A fetched SVG is never rendered inline.
- **Updates:** a daily check (only while a registry-installed agent exists) marks **Update to X**. **Update…** shows the same confirm, installs the new version beside the old one, runs Test, then switches. The old folder is deleted only after the new version passes. Chats move to it on their next message, with resume.
  - The check runs hourly but reads the index only when an agent's last check is a day old. It learns nothing from a stale or missing index. An update that Spark can't install (no checksum, wrong chip) is not offered, and **Version** says which version and why. **Up to date** shows only when a check in the last two days found nothing newer.
  - Versions that differ only in letter case are the same version, because they share a folder on a Mac.
  - A version is "new" when the registry lists a different one, so a release the maker took back is offered as its replacement.
  - An environment value the user changed, added or removed is kept. A value still equal to the old version's takes the new version's.
  - When the agent worked before, a new version that asks for a sign-in counts as failing its test.
- **Missing file:** a missing or unrunnable install shows **Missing file** with **Reinstall <version>**, and Settings → Health lists it.
- **Reinstall** fetches the version that is saved, from the install plan kept with the agent, because the registry lists only the newest version. It needs no second confirm: it accepts only the bytes whose sha256 the user already confirmed.
- **Remove** deletes the agent, cancels its running update and deletes Spark's folder for it once no chat uses it. The agent's own settings and sign-in stay.
- **Kiro:** listed like any entry, but never preselected or promoted while its subscription terms on third-party harnesses are unclear.

### What changed from the first design

- An install, update or reinstall is a durable row, not a request (below), and the registry index is cached in the database.
- An npx or uvx entry whose program is missing says what is needed and where to get it. The login PATH is read once per process, so a program that adds a new PATH folder is found after Spark restarts.
- `uvx` entries are installable when `uvx` is present; the mock showed them as not available.
- An npx or uvx install whose program can't be found at the test fails instead of saving an agent that can't start.
- Every download refusal, limit and archive rule is in `custom-agents/install/` (`decide.ts`, `limits.ts`, `archive-format.ts`): 600 MB to download, 2 GB unpacked, 50,000 files, 5 redirects.
- Zip archives that are encrypted or use zip64 are refused.
- If the registry returns to a version a running chat still uses, installing it replaces that folder under the chat.

`tests/browser/agent-install.spec.ts` runs browse, install, a damaged download, a failed and a good update, reinstall and remove against the real API, a local HTTPS server and a fixture agent. It needs macOS, so CI skips it.

### How an install runs

An install is a row in `agent_installs`, not a request, so closing Settings or losing the connection changes nothing. The row is the only arbiter: every step moves it forward in the database, and a step that can't (cancelled, or the agent was removed) stops quietly.

```
download   starting → downloading → checking → unpacking → testing → done
npx, uvx   starting → testing → done
any active state → failed | cancelled
```

- One active row per registry entry: a repeated request gets the install already running. The request carries a digest of everything the confirm showed (address, sha256 or package, command, arguments, environment, license); when the registry now says something else, Spark refuses and shows the details again.
- Nothing launchable changes before **done**, one transaction that writes the agent, its version pin and the row. Until then an update leaves the old version in use.
- After an install or a reinstall the agent is saved whatever the test says, and the result says what to do next. A failed test replaces an older good one, so the agent reads **Test failed**. An update is saved only when the test passes.
- A finished install deletes the older finished rows of the same agent, so an earlier failure doesn't come back when the agent is removed.
- When Spark stops or crashes, a running install becomes failed ("Spark closed before this finished"). It is never resumed on its own.
- Folders are deleted in one place, the sweep: at start, when an install ends, after Remove and hourly. It deletes a version's folder only when no agent and no active install names it and nothing uses it: no running chat of that agent, and no process whose program or arguments name the folder. When Spark can't list processes, the folder counts as in use.
- A cancelled test can't be interrupted: Spark ignores its result and ends the program when the test finishes or times out (45 seconds, or 180 for npx and uvx, whose first run downloads the package).
- Launching an agent whose file is gone fails with "Reinstall it in Settings → AI providers".

## 7. Build order

1. This document and the mock.
2. Core and safety: contracts, migration, store, the `acp` definition and launch, options by category, resume and load, terminal auth, every role refusal with tests, the composer picker and tag.
3. Your own command: the Agents group, the add and edit form, Found on this Mac, the executable picker, Test, sign-in, defaults from the probe, Remove.
4. Registry: browse, install, the fill-in chain, pinning, the daily check, Update, Reinstall, Health.

## 8. Not built

- Sharing a custom agent across computers, or with paired devices.
- Promoting a known agent (such as OpenCode) to a gated agent with Spark's own rules for it.
- ACP's draft `providers/set` for pointing an agent at a custom model endpoint.
- Windows installs.
