# Model cards

> **Changed (October 10, 2026).** Per-role model routing, the routing shadow and the `routing:*`, `bench:harness` and `jev:versus` scripts are removed ([SIMPLE_ORCHESTRATION.md](SIMPLE_ORCHESTRATION.md)). A chat runs on the model the user picks, or the agent's default on **Auto**. What this file says about how routing reads the cards is history; the cards themselves and the Models page stay.

Model cards hold vendor facts and our own benchmark numbers per model. See [JEV.md](JEV.md) for Jev's questions and [HARNESS_PLAN.md](HARNESS_PLAN.md) for the routing rules that use tiers.

> **Round 10 (September 27, 2026): routing is rules-only.** A pinned model always runs; on Auto the rules pick the chat's model, the middle tier for a trivial edit and the top tier for destructive or complex work, and the harness never picks the fast tier or a retiring model ([ROUTING_PLAN.md §4](ROUTING_PLAN.md#4-policy-that-stays-in-code)). Jev answers one observed `tier` question (small, mid or top of the chat's provider, with the card lines below as option text) and its pick is recorded as "Jev would have used …" for the Harness tab's rule-vs-Jev comparison, never applied. The provider, per-provider model and effort questions, the routing gates and the frontier gate are gone, and so is the "Allow frontier models" switch (`profiles.allow_frontier`, dropped by `0039_lean_harness.sql`): pinning a frontier model still works. Cards still supply prices, tiers, the effective default model, Settings → AI providers → Models and the tier question's text. Since September 30 the Builder's route score also reads each card's tier (expected quality), its input, cache-read, cache-write and output prices (the task's cost and the cost of leaving a warm session) and the measured Builder rows ([ROUTING_PLAN.md §12](ROUTING_PLAN.md#12-cache-aware-routing-and-the-route-score-september-30-2026-policy-route-score-1-cache-aware)). The sections below describe the cards as they work today.

## Models for delegated work (November 29, 2026)

The user picks a **Light**, **Medium** and **Heavy** model per provider on the Models tab. The chat's agent is told those three models in its delegation instructions and chooses one per slice it hands to a sub-agent. Spark picks nothing and enforces nothing.

- **Session.** The instructions are part of what a live agent session is opened with, so changing a slot, or a model list that changes the suggestion, reopens the chat's session with resume on its next turn. A first try put the names in a note on every turn instead; that kept sessions open but put Spark's text in front of every message the user typed, which nine turn tests rightly refused.
- **Storage.** `delegation_tiers` (workspace, provider, tier, model) holds only the user's choices. A choice whose model the agent no longer offers is ignored.
- **Suggestion.** With no choice, a slot uses the first offered, non-retiring model whose card tier is small (Light), mid (Medium) or top (Heavy). Frontier is never suggested; the user can choose it.
- **What the agent can name.** Claude's sub-agent tool accepts only the aliases `haiku`, `sonnet`, `opus` and `fable` (claude-agent-sdk 0.3.326, `AgentInput.model`), so a Claude model is offered only when its id is one of them (with or without a `[1m]` suffix); a pinned id such as `claude-opus-5` can't be named and is not offered. Codex's `spawn_agent` takes a model id (codex 0.169.0). Other providers get no slots and no tier line.
- **Code.** `delegation-tiers/slots.ts` (pure), `delegation-tiers/load.ts`, `persistence/delegation-tiers.ts`, `PUT /api/delegation-tiers/:provider` (Mac only), and the tier line in `agents/delegation-policy.ts`. `GET /api/model-cards` carries each provider's slots.
- **Live runs (November 29, 2026, `apps/server/test/delegation.live.test.ts`, `pnpm test:live`).** Real turns through the worker in a test database, lead on the top model.
  - Claude, small job: one slice, delegated to the Light model; the lead re-ran the tests itself.
  - Claude, three-part job: before the wording named what each tier is for, both building slices went to Light. After it, the two building slices ran on Medium (Sonnet 5.5) and the listing slice on Light (Haiku 5.5), with the table shown once the workers had started and again, with statuses, at the end.
  - Claude, a check that cannot pass: the lead saw the contradiction itself, changed nothing, delegated nothing and asked the user. Rerun with "Hand this to one worker without reading the test yourself first" added to the task: the worker (Medium, Sonnet 5.5) ran the check, reported blocked without changing the test, and the lead confirmed it and asked the user whether to fix the test.
  - Codex (codex 0.169.0), three-part job: it did the work itself and delegated nothing, twice, including with a sentence saying Spark's instruction counts as an explicit request (removed again). When the user's message said "Use your sub-agents for the three parts", it started three workers, all on Medium (GPT-6 Sol), and wrote both tables. Codex's `spawn_agent` description (codex 0.169.0, `multi_agents_spec.rs`) says not to spawn sub-agents "unless the user or applicable AGENTS.md/skill instructions explicitly ask for sub-agents, delegation, or parallel agent work", and not to set `model` "unless the user explicitly asks for a different model". Spark's lines reach it as developer instructions, which it does not count: a third try, saying these are the applicable instructions and they explicitly ask for delegation, again did the work itself after saying it would delegate (removed). The tier line tells the agent to set each worker's model and says the user explicitly chose a model only for the tiers they picked in Spark (not for suggestions), since Codex sets `model` only on the user's choice.
  - Codex since December 26, 2026 (codex 0.180.0): Spark turns on Codex's `features.multi_agent_v2` with a hint that Spark's delegation rules are a standing request, so Codex delegates without the user asking; in a three-part job both builders ran on Medium (GPT-6 Sol) under a GPT-6 Astra lead. See [DELEGATION.md](DELEGATION.md).
  - Each case ran once or twice. This is evidence that the path works, not a measure of how often.

## Checking for new models (November 29, 2026)

The API process checks once a day whether a connected agent offers new models (`model-cards/refresh-sweep.ts`): a minute after start and then hourly, it starts each connected agent whose saved model list is over 24 hours old, reads its list and saves it. A list saved by a turn in the last day counts, so an agent in daily use is never started for this. A failure keeps the old list and is logged. The sweep is off under the fake agent runtime. **Check for new models** on the Models tab does the same at once through `GET /api/providers/:provider/capabilities?refresh=1`, and `GET /api/model-cards` reports `modelsCheckedAt` per provider.

This refreshes only what the agent offers. The vendor facts in `vendor-cards.json` (prices, tiers, strengths) are still updated by hand; a model with no card shows under **No card yet**.

## Models the user adds (November 29, 2026)

A model the agent offers with no card is listed under **No card yet**. **Add** saves a size (small, mid, top or frontier) and a note for it in `added_models` (`PUT /api/model-cards/:provider/added`, Mac only; a null size removes it). An added model is listed with the carded ones and its size feeds the delegated-work suggestion (`providerDelegation`'s `added` argument). It changes nothing else: `modelTier`, prices and cost estimates still read only the vendor file, and an added model the agent stops offering is ignored.

## What each agent reports per model (November 30, 2026)

Checked in the installed packages: codex-acp 2.7.0, the bundled `@openai/codex` 0.169.0, claude-agent-acp 0.108.1 and `@anthropic-ai/claude-agent-sdk` 0.3.326. Raised on December 15, 2026 to codex-acp 2.16.0, `@openai/codex` 0.178.0, claude-agent-acp 0.118.0 and the SDK 0.3.347, and on December 19, 2026 to codex-acp 2.16.1 and claude-agent-acp 0.118.1 (the same `@openai/codex` and SDK), and on December 21, 2026 to claude-agent-acp 0.119.0 and the SDK 0.3.353, and on December 26, 2026 to codex-acp 2.18.0, `@openai/codex` 0.180.0, claude-agent-acp 0.120.1 and the SDK 0.3.355; the catalog contract test passes against them.

| Fact                     | Codex                                                                                                                                                                                                                                            | Claude                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| ------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Effort levels per model  | Yes: `codex debug models` lists `supported_reasoning_levels` for every model. codex-acp also lists each `model[effort]` pair in the legacy `models.availableModels` of the new-session response (`createModelState`), which Spark does not read. | Only for the current model: claude-agent-acp builds the `thought_level` option from the SDK's `ModelInfo.supportedEffortLevels` of the current model (`session-effort.js` `buildEffortConfigOption`, line 87). Reading the others means switching the session through every model; tried in the probe on November 30, 2026, switching claude-agent-acp 0.108.1 through its 14 models made the probe fail with "Claude is rate limited" while the unchanged probe took 0.5 s, so Spark doesn't, and the card's levels are used. |
| Default effort           | Yes: `default_reasoning_level`. codex-acp sends it only as the AIR "recommended" `_meta` to AIR clients.                                                                                                                                         | Not exposed. `ModelInfo` has no default; the adapter's "recommended" is medium-or-first and only for AIR clients. The card's `defaultEffort` is used.                                                                                                                                                                                                                                                                                                                                                                          |
| Retirement and successor | Yes: `upgrade.retirement_at` and `upgrade.model` (for example GPT-5.6 Sol and Terra, retiring 2026-12-23T20:00Z, upgrade to GPT-6.2 Sol and GPT-6.1 Terra). codex-acp passes none of `upgrade` through ACP.                                      | Not exposed. `ModelInfo` (sdk.d.ts) has no status or date; the card's `retiresNotBefore` and `retired` are used.                                                                                                                                                                                                                                                                                                                                                                                                               |

`codex debug models` (without `--bundled`) prints the catalog Codex itself uses, refreshed the way Codex refreshes it; its output is about 800 KB because each entry carries instructions, so Spark reads it with a 16 MB buffer and keeps only the slug, visibility, levels, default and `upgrade` (zod, `agents/acp/codex-model-facts.ts`). Hidden models (`visibility: "hide"`) are skipped. It runs as a background process with no window, in the probe (so **Check for new models** and the daily list check get it) and, while the saved list is fresh because turns keep it so, once a day per API process start from the model list sweep. Spark saves no Claude facts; turns save no facts for any agent.

Facts are stored per provider in `provider_capabilities.model_facts` (`0295_model_facts.sql`), a map from model id to `{ efforts, defaultEffort, retiresOn, successor }`. A probe with a catalog or the daily read replaces it; a turn's capability save, and a probe whose catalog read failed, leave it alone. `codex debug models` runs with Spark's own environment, not the probe's, so a Codex API key Spark keeps in the keychain is not passed to it; it reads the catalog the signed-in CLI uses. It is validated with zod when written and when read, and an invalid value reads as no facts.

`getCapabilities` builds each model option's lifecycle in `model-cards/model-facts.ts`:

- **Effort levels and default:** the agent's, then the card's, then none, so the pickers show every reported level. A default is kept only when the model offers it.
- **Retirement:** the earlier of the agent's `retiresOn` and the card's `retiresNotBefore`, plus the card's `retired`, so a model counts as retiring when either source says so. `retirementOf` reads the merged option's own date, so delegated-work slots, the nearest-usable replacement and access suggestions follow agent-reported retirement too. `usableDefault` still reads the card alone.

Codex's catalog includes models it hides itself (`visibility: "hide"`: GPT-5.6 Sol, Terra); codex-acp never lists those. Their facts are skipped with them.

## Legacy models, each model's default effort and the Codex version line (December 5, 2026)

Checked against codex-acp 2.7.0 and the catalog of codex 0.174.0 (`apps/server/test/acp-codex-models-contract.test.ts`, which runs the adapter's own `createModelConfigOption` over `agents/acp/codex-catalog.fixture.ts`).

- **Why a model Codex lists showed as not offered.** Spark dropped every model whose description starts with "Older", "Legacy" or "Deprecated" (`capabilities.ts`), so GPT-6 Sol and GPT-5.6 Luna never reached the saved list and their cards read "not offered". With the pinned adapter and that catalog, every other listed model reaches its card: the adapter names "GPT-6.1 Terra" and "GPT-6.1-Sol" alike as "6.1 Terra" and "6.1 Sol" (`formatModelDisplayName` drops `gpt-` and splits on hyphens), which the cards match. A model Codex itself does not list (an older Codex, or a catalog it has not refreshed) is not something Spark can offer.
- **Legacy models are listed.** `capabilitiesFrom` keeps them, after the current ones, with `legacy` set to the agent's word ("Legacy", "Older", "Deprecated"). The Models tab and the model picker show the word with a clock icon. A legacy model is never the default (`defaultModelAmong`, `effectiveDefaultModel`), never a delegated-work suggestion (`providerDelegation`; the user can still choose it) and never an automatic replacement (`nextEveryday`, `nearestUsable`). Retirement is unchanged.
- **Effort.** `resolveEffort` (`providers/efforts.ts`) picks, in order and only from the levels the model offers: the chat's, Spark's or step's own effort; the provider default when the user changed it; the model's default (`model_facts`, then the card); the provider default. Setup seeds every connection with `medium` and nothing stored says whether the user chose it, so a saved `medium` is treated as the seed and comes after the model's default, while any other saved level is the user's and comes before it. No migration. It runs where a chat's settings are read (`effectiveSettings`, so the composer shows the level that will be sent, with `savedEffort` when the saved one differs) and where a run's settings are built (`settingsOf` in `workflow/run-input.ts`, which covers Sparks, steps, Ask Spark and meetings). A Spark that names its own model and no effort no longer takes the chat's effort (`sparkRunSettings`).
- **On a model switch** the resolved level is sent with `session/set_config_option` after the model whenever it differs from what the session holds, so "using its default effort" in the picker is what is sent. The run note "keeping the current effort" remains for a level the live session does not list.
- **Codex version line.** `GET /api/model-cards` carries `cli` for a connected Codex (`agents/acp/installed-cli.ts`: the located `codex --version`, cached per binary, and `outdated` when it is below the `@openai/codex` version codex-acp is built against, 0.180.0). Nothing is stored. The Models tab shows one line with **Check for new models** when it is outdated or a card that is not retired has no offered model. It is not read under the fake agent runtime.

## Fast mode per chat (December 5, 2026)

Checked in the installed packages and pinned by `apps/server/test/acp-codex-models-contract.test.ts`:

|                     | Codex (codex-acp 2.7.0)                                                        | Claude (claude-agent-acp 0.108.1)                         |
| ------------------- | ------------------------------------------------------------------------------ | --------------------------------------------------------- |
| Option              | `fast-mode` (`FastModeConfig.ts`), a speed selector mapped to `off` and `fast` | `fast` (`session-fast-mode.js`), a boolean                |
| Shown when          | the current model's `additionalSpeedTiers` has `fast`                          | the SDK reports fast mode supported for the current model |
| What it does        | sends the turn with service tier `fast`                                        | sets Claude Code's `fastMode` flag                        |
| The adapter's words | "1.5x speed, increased usage"                                                  | "Faster responses on supported models"                    |

Neither adapter states a price, so the guide says only that it may cost more or use more of the plan; the switch itself shows its name alone.

- **Stored** per chat and provider in `conversations.overrides[provider].fast`, off by default, with no migration. A chat that had turned the same option on under **Options** reads as fast. `agents/acp/fast-option.ts` is the one place that names each agent's option.
- **On a run** it rides in `runs.config_values` under the agent's own option id (`withFast` in `api/run-target.ts`), so a restarted run and a Spark step on the same agent carry it as they carry any option.
- **Applied** after model and effort (`applyFast` in `apply-settings.ts`), when the session offers a boolean toggle or Codex lists both Standard and Fast. Spark never selects Ultrafast automatically. A model that does not offer it gets nothing sent and one note, "… doesn't offer fast mode; running at standard speed". An agent that refuses the change gets a note too and the turn goes on. A kept session whose toggle differs from the chat is set to match, so turning it off takes effect on the next turn without a new session; fast mode is not part of the session key.
- **Per-model availability** is `model_facts[model].fast`: for Codex from the catalog's `additional_speed_tiers`, and for every agent from what a session lists for its current model (`ProviderCapabilityReport.fast`, merged per model in `saveCapabilities`). Claude reports it only for the current model, so a Claude model shows the toggle after the probe or a turn has run on it. The probe records every model it visits, which is the starting model and, only for an agent whose starting model lists no effort levels, the others; it does not switch a Claude session through every model, since that made the probe fail with a rate limit (see above). For a pinned model the agent no longer lists, the picker follows the model the run will use (`runModelId`, from `cardIds` and `runsUnlistedModels` in the capabilities).
- **Shown once.** `capabilitiesFrom` and `getCapabilities` leave the agent's own option out of the generic options, so **Fast mode** is the only control.
- **Cost.** The cards hold standard-tier prices. A turn that ran in fast mode gets no token estimate (`createLiveCost.standardTier`, `recordRunMetrics`); a cost the agent reports is recorded as before. No price data changed.
- **Not built:** a Fast setting of a Spark's own.

### Saved picks of a retiring model

`GET /api/model-cards` returns `retiringPicks`: each retiring or retired model that a saved pick names, with the count and a successor. Saved picks are the provider default (`provider_connections.model`), delegated-work choices (`delegation_tiers`), Spark models (`teammates.model`), the meeting model and Ask Spark's model when its choice is **Pick**. Chats' own choices are not counted. The successor is the model the agent names in `upgrade.model` when it is offered and not retiring, otherwise the existing nearest-usable replacement (`nearestUsable`); when a delegated-work choice names the model, both are taken only from models a sub-agent can run; with neither, there is no button.

Nothing rewrites those picks on its own; they keep running through the existing fallbacks. **Switch to …** in Health and on the Models tab sends `POST /api/model-cards/:provider/switch-picks` (`never` in the remote route rules), which updates every pick that still names the old model in one transaction (a repeat or a pick changed meanwhile updates nothing), refuses a successor that can't be a sub-agent model while a delegated-work choice names the old one, records a `models_switched` entry in the remote control activity log with no device and the counts, and then lets linked chats follow a switched Spark like any Spark edit, best effort (a failure is logged and not retried).

### Effort on a model switch

When a saved effort isn't offered by the model a chat or the defaults now use, the picker and Settings → AI providers show one line, "Ultra isn't offered by GPT-6 Luna; using its default effort, Medium." Since December 5, 2026 the turn is sent that default (see below). Nothing stored changes.

### Added models that gain a card

At API start and in each model list sweep, `dropCardedAddedModels` deletes an `added_models` row whose model now matches a card, by id or by the label the agent offers it under.

## Why

Before cards, when Jev picked the provider, model and effort for every agent, it saw only:

- the provider name
- each model's id, label and the adapter's one-line description (for example "Sonnet 5 · Efficient for routine tasks")
- the effort names

Tiers came from a regex in `orchestration/tiers.ts` (`haiku|luna` is 0, `sonnet|sol` is 1, `opus|astra` is 2), now only the fallback. So Jev knew nothing about price, speed, limits or how each model did on our own benchmark. The regex also gets some models wrong:

- **Fable 5.1 (`claude-fable-5-1[1m]`) has no tier.** It is left out of the ladder, and `notPricier` treats it as unknown.
- **`gpt-5.6-sol` gets the middle tier**, but it is the 5.6 family's flagship ($4/$20, above 6 Sol's $2/$10).
- **Nothing knows that Haiku 4.5 does not support the API effort parameter**, yet routes read "Haiku 4.5 · low".

A model card holds the vendor facts plus what we measured ourselves. Jev gets a short version of each card, and tiers come from the cards.

## Data gathered

Files:

- `apps/server/src/model-cards/vendor-cards.json`: vendor facts for the Claude, Codex and Z.ai models and their provider cards
- `apps/server/src/model-cards/measured-seed.json`: 30 measured rows from the three benchmark rounds that have JSON

### Vendor facts (checked September 26, 2026)

Prices are USD per million tokens (input / cached input / output). "Ids we see" are the values the ACP adapters offer (from `provider_capabilities`, captured September 26). The cards name the GPT-6 family "GPT-6 Luna", "GPT-6 Sol" and "GPT-6 Astra" so it reads as a family next to GPT-5.6 in Settings → AI providers → Models; the Codex agent offers them as "6 Luna", "6 Sol" and "6 Astra", which the cards still match.

| Model         | Ids we see                     | Tier     | Price              | Context / max output | Speed (vendor)             | Reasoning                                             | Knowledge |
| ------------- | ------------------------------ | -------- | ------------------ | -------------------- | -------------------------- | ----------------------------------------------------- | --------- |
| Haiku 5.5     | not offered (October 7)        | small    | 0.10 / 0.01 / 0.50 | 1M / 128K            | fastest                    | adaptive; low to max, default medium                  | Jun 2026  |
| Haiku 4.5     | `haiku`                        | small    | 1 / 0.10 / 5       | 200K / 64K           | fastest                    | extended thinking; **API effort not supported**       | Feb 2025  |
| Sonnet 5      | `sonnet`                       | mid      | 2 / 0.20 / 10      | 1M / 128K            | fast                       | adaptive; low to max, default high                    | Jan 2026  |
| Sonnet 5.6    | `sonnet` (Claude Code 2.1.354) | mid      | 2 / 0.10 / 10      | 1M / 128K            | fast                       | always thinks; low to max, default medium             | Oct 2026  |
| Opus 5.5      | `opus[1m]`                     | top      | 4 / 0.20 / 20      | 1M / 128K            | moderate                   | always thinks; low to max, default **medium**         | Jun 2026  |
| Opus 5.6      | `opus` (Claude Code 2.1.354)   | top      | 4 / 0.20 / 20      | 1M / 128K            | moderate                   | always thinks; low to max, default medium             | Oct 2026  |
| Fable 5.1     | `claude-fable-5-1[1m]`         | frontier | 10 / 0.25 / 50     | 1M / 128K            | slower                     | always thinks; low to max, default high               | Jun 2026  |
| Fable 5.2     | `claude-fable-5-2[1m]`         | frontier | 8 / 0.20 / 40      | 1M / 128K            | moderate                   | always thinks; low to max, default medium (API: high) | Jun 2026  |
| GPT-6.2 Sol   | `gpt-6.2-sol` (Codex default)  | mid      | 2 / 0.10 / 10      | 1.05M / 128K         | fast                       | low to ultra, default low                             | Jun 2026  |
| GPT-6.2 Astra | `gpt-6.2-astra`                | frontier | 8 / 0.40 / 40      | 1.05M / 128K         | fast                       | low to ultra, default low                             | May 2026  |
| GPT-6.1 Sol   | `gpt-6.1-sol`                  | mid      | 2 / 0.10 / 10      | 1.05M / 128K         | fast                       | low to ultra, default low                             | Apr 2026  |
| GPT-6.1 Terra | `gpt-6.1-terra`                | mid      | 1 / 0.05 / 5       | 1.05M / 128K         | fast                       | low to ultra, default low                             | Jun 2026  |
| GPT-6 Luna    | `gpt-6-luna`                   | small    | 0.10 / 0.01 / 0.50 | 1.05M / 128K         | fast (reasoning "High")    | low to max, default medium                            | May 2026  |
| GPT-6 Sol     | `gpt-6-sol`                    | mid      | 2 / 0.20 / 10      | 1.05M / 128K         | fast (reasoning "Highest") | low to ultra, default medium                          | Apr 2026  |
| GPT-6 Astra   | `gpt-6-astra`                  | frontier | 10 / 1 / 50        | 1.05M / 128K         | fast (reasoning "Highest") | low to ultra, default medium                          | Apr 2026  |
| GPT-5.6 Luna  | `gpt-5.6-luna`                 | small    | 0.20 / 0.02 / 1.20 | 1.05M / 128K         | fast                       | low to max, default medium                            | Feb 2026  |
| GPT-5.6 Terra | `gpt-5.6-terra`                | mid      | 2 / 0.20 / 12      | 1.05M / 128K         | fast                       | low to ultra, default medium                          | Feb 2026  |
| GPT-5.6 Sol   | `gpt-5.6-sol`                  | top      | 4 / 0.40 / 20      | 1.05M / 128K         | fast                       | low to ultra, default low                             | Feb 2026  |
| GPT-5.5       | retired from Codex             | top      | 5 / 0.50 / 30      | 1.05M / 128K         | fast                       | low to xhigh, default medium                          | Dec 2025  |

Notes:

- **Claude caching.** Cache reads are 0.1x the input price, but 0.05x on Opus 5.5, Opus 5.6, Sonnet 5.5 and Sonnet 5.6, and 0.025x on Fable 5.1 and 5.2. Claude has no long-context surcharge, except Haiku 5.5.
- **Haiku 5.5 (added October 7, 2026).** It is priced by prompt length: a prompt over 100K tokens pays $0.50 input, $0.05 cache read, $0.625 cache write and $2.50 output. The schema holds one price, so the card stores the up-to-100K price and the higher one is in the price note, as with OpenAI's long-context rate. Its card matches the id `claude-haiku-5-5` and the label "Haiku 5.5" only; an adapter that lists `haiku` as "Haiku 5.5" reaches the card through the label. claude-agent-acp 0.81.2 does not list it (it still offers `haiku` as "Haiku 4.5"); Claude Code 2.1.282 accepts `--model claude-haiku-5-5` with an "unrecognized model" notice and reports a 200K window for it. Sources: https://platform.claude.com/docs/en/models/haiku-5-5/overview, https://platform.claude.com/docs/en/about-claude/pricing, https://platform.claude.com/docs/en/build-with-claude/effort and https://www.anthropic.com/claude-haiku-5-5, checked October 7, 2026.
- **Re-check and Fable 5.2 (November 29, 2026).** Fable 5.2 (`claude-fable-5-2`) is $8 input, $10 cache write, $0.20 cache read (0.025x), $40 output, with a 1M window, 128K output, a June 2026 cutoff, moderate latency and a retirement date of no sooner than November 9, 2027; fast mode is $16/$80. The vendor lists Fable 5.1 as legacy but active (no sooner than September 1, 2027) and Sonnet 5 as legacy (Sonnet 5.5 is current), so neither is marked retired. Haiku 4.5 is still active and legacy, with retirement no sooner than October 15, 2026, so its card is not marked `retired` even though `pnpm model-cards:check` warns that the date has passed. GPT-5.5 left Codex for ChatGPT sign-ins on October 14, 2026 (API keys unaffected) and is marked `retired`. The GPT-5.6 Sol promotional price now runs through November 30, 2026. Sources checked that day: the Anthropic models overview, pricing, effort, choosing-a-model, model deprecations, and the Fable 5.2, Fable 5.1, Sonnet 5, Opus 5.5 and Haiku 4.5 pages; Claude Code's prompt caching page; OpenAI's pricing and model pages and the Codex models page; Z.ai's pricing and GLM-5.3 pages. Not re-verified: the provider cards' repo-doc sources (the adapters are now claude-agent-acp 0.108.1 and codex-acp 2.7.0, not the 0.81.2 and 1.13.1 the cards describe), the GPT-6 reasoning ratings (the Codex page shows no values), and the Z.ai Claude Code page's quota and effort-mapping claims (it now maps to GLM-5.4, which has no card). GPT-6.1 Sol, GPT-6.1 Terra and GPT-6.2 Sol (mid) and GPT-6.2 Astra (frontier) got cards the same day, from their OpenAI model pages, the pricing page, the models overview and the Codex models page.
- **Effort levels (November 29, 2026).** A card's `efforts` and `defaultEffort` are what the agent offers for that model, since that is what Spark can ask for: for Codex the model list codex 0.169.0 serves (`codex debug models`: no `none`, and `ultra`, a sub-agent mode, on every model but the Lunas), for Claude the model catalog in Claude Code 2.1.326 (Sonnet 5.5 and Fable 5.2 start at medium there, high in the API; Haiku 4.5 has no levels). API-only levels and API defaults are in the note. `effortKeepsCache` is set for Haiku 5.5, Sonnet 5.5, Opus 5.5, Fable 5.1 and Fable 5.2, the models Claude Code's prompt caching page says keep the cache across an effort change. The provider catalog's fallback lists, used before an agent reports its levels, are tested to equal the union of the carded levels.
- **Opus 5.6 and Sonnet 5.6 (December 21, 2026).** Both need Claude Code 2.1.354, which lists them as `opus` ("Opus 5.6") and `sonnet` ("Sonnet 5.6") and never under a full id, so their cards match those rows by label. Whether the 5.5 models are listed too depends on the session: with a placeholder API key and an empty config folder, 2.1.354 through claude-agent-acp 0.119.0 listed only `default`, `opus`, `fable`, `sonnet` and `haiku`, and added a `claude-opus-5-5` row only to a session started on that model. The list under a subscription sign-in was not checked. On 2.1.353 the aliases are still the 5.5 models. Prices equal the 5.5 models'. Fast mode for Opus 5.6 exists only on Google Cloud, so its card says it is not offered on the Claude API or subscriptions. Opus 5.6 needs 30-day data retention unless the organization is eligible for an exception. The same check corrected the Sonnet 5.5 cache read from $0.20 to $0.10 and marked both 5.5 models as legacy in their weak spots; neither has a scheduled retirement before September 2027. The other Claude cards were not rechecked. Sources: the overview, "what's new", prompting and migration pages of both models, pricing, effort, model deprecations, choosing a model, and Claude Code's model configuration, fast mode, prompt caching and zero data retention pages (stored per card).
- **OpenAI long context.** Over 272K input tokens, OpenAI charges 2x input and 1.5x output for the whole request.
- **Speed labels.** OpenAI rates every one of these models "Fast", so its speed label doesn't separate them. The OpenAI speed class is therefore the vendor label, and the tier carries the real difference.
- **Retirements.** Haiku 4.5 retires no sooner than October 15, 2026. GPT-5.5 retires from ChatGPT sign-ins (and so from Codex) on October 14, 2026.

Sources, each checked September 26, 2026 (also stored per card):

- https://platform.claude.com/docs/en/models/overview
- https://platform.claude.com/docs/en/about-claude/pricing
- https://platform.claude.com/docs/en/about-claude/models/choosing-a-model
- https://platform.claude.com/docs/en/build-with-claude/effort
- the "what's new" pages for Opus 5.5, Sonnet 5 and Fable 5.1, and the Haiku 4.5 overview
- https://developers.openai.com/api/docs/pricing
- https://developers.openai.com/api/docs/models/ (gpt-6-astra, gpt-6-sol, gpt-6-luna, gpt-5.6-sol, gpt-5.6-terra, gpt-5.6-luna, gpt-5.5)
- https://learn.chatgpt.com/docs/models (the Codex models page; developers.openai.com/codex/models redirects there)

Strengths and weak spots per model are in the JSON. They are short phrases from those pages, not our opinion.

### Provider cards (from ACP_AGENTS.md)

|                      | Claude (claude-agent-acp 0.81.2)                                                                                             | Codex (codex-acp 1.13.1, patched)                                                                         |
| -------------------- | ---------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------- |
| Do mode              | yes                                                                                                                          | yes, since September 26: the patched `ask-every-action` mode (see [CODEX_DO.md](CODEX_DO.md))             |
| Asks before commands | every edit and command, read-only ones included                                                                              | only for actions outside its sandbox                                                                      |
| Sandbox              | none at OS level; tools limited, secret file edits denied, Bash unsandboxed after approval, its tools bypass our path policy | true read-only sandbox, but it can read the whole disk; the chat file editor can still write under `/tmp` |
| Resume               | yes, across processes                                                                                                        | yes (`thread/resume`)                                                                                     |
| Review use           | yes                                                                                                                          | yes: the default Critic for a Claude chat; slow on R1 (over a minute)                                     |
| Cold start           | 8–10 s                                                                                                                       | 4–9 s                                                                                                     |
| Cost                 | reported                                                                                                                     | estimated from tokens                                                                                     |

## Design

### Schema (`packages/contracts/src/model-cards.ts`)

```ts
modelTierSchema = z.enum(['small', 'mid', 'top', 'frontier']);
cardCategorySchema = z.enum(['question', 'fix', 'feature', 'refactor', 'review', 'plan', 'destructive']);

modelCardSchema = z.object({
  provider: z.string(),                       // 'claude' | 'codex' | 'glm'
  id: z.string(),                             // vendor id, 'claude-sonnet-5'
  label: z.string(),                          // 'Sonnet 5'
  match: z.object({ ids: z.array(z.string()), labels: z.array(z.string()) }),
  tier: modelTierSchema,
  price: z.object({ inputPerMillion, cachedInputPerMillion, cacheWritePerMillion: nullable, outputPerMillion, note }).nullable(),
  contextTokens: z.number().int(), maxOutputTokens: z.number().int(),
  speed: z.enum(['fastest', 'fast', 'moderate', 'slower']),
  reasoning: z.object({ mode, efforts: z.array(z.string()), defaultEffort: nullable, note,
    effortKeepsCache?: boolean }), // true: an effort change keeps the prompt cache (Opus 5.5), so a Builder session resumes across it
  strengths: z.array(z.string()).max(4), weakSpots: z.array(z.string()).max(4),
  blurb: z.string().max(60),                  // hand-written, goes into Jev's text
  knowledgeCutoff: z.string(), retiresNotBefore: z.string().nullable(),
  retired: z.boolean().optional(),            // set once retiresNotBefore has passed
  sources: z.array(z.object({ url: z.string(), checkedAt: isoDate })).min(1),
});

providerCardSchema = z.object({
  provider, label, adapter,
  doMode: z.enum(['yes', 'no']), asksBeforeCommands: z.enum(['every', 'outside-sandbox-only', 'never']),
  sandbox, resume: z.enum(['yes', 'no']), review: z.enum(['yes', 'no']),
  coldStartSeconds: z.tuple([z.number(), z.number()]), costSource: z.enum(['reported', 'estimated']),
  everydayModels: z.array(z.string().min(1)), // effective default, best first, when the adapter default is not wanted
  strengths, limits, jevText: z.string().max(160), sources,
});

modelStatSchema = z.object({
  source: z.enum(['benchmark']), round: z.string(), measuredOn: isoDate, file: z.string(),
  provider, model /* card id */, agentModel /* raw ACP id */, effort: nullable,
  role: z.enum(['direct', 'scout', 'architect', 'builder', 'critic']), category: cardCategorySchema,
  n: positive int, passed: int ≤ n, meanCostUsd, costSource, meanWallMs, sharedCredit: int ≤ n,
});

modelCardViewSchema   // what GET /api/model-cards returns: card, provider card, stats by category, staleness flags, jevText
```

- `vendorCardsFileSchema` wraps `{ schemaVersion: 1, checkedAt, providers, cards }`.
- Contract tests parse both JSON files, so a malformed edit fails `pnpm check`.

### Where the cards live

- **Vendor facts: a versioned file in the repo.** It lives at `apps/server/src/model-cards/vendor-cards.json`, is parsed with `vendorCardsFileSchema` at start-up, and fails loudly if invalid. A price or model change is a reviewed diff with new `sources[].checkedAt` dates. Z.ai's cards (GLM-5.3-Flash small, GLM-5.3 top) and its provider card come from `docs/reference/zai/GLM_NOTES.md`; cards are matched per provider, label first, because Z.ai's adapter ids are Claude's slot names (`opus`, `haiku`).
- **Measured stats: a database table.** Migration `0030_model_stats.sql`:

  ```sql
  create table model_stats (
    source text not null, round text not null, measured_on date not null, file text not null,
    provider text not null, model text not null, agent_model text not null, effort text,
    role text not null, category text not null,
    n int not null check (n > 0), passed int not null check (passed between 0 and n),
    mean_cost_usd numeric not null, cost_source text not null, mean_wall_ms int not null,
    shared_credit int not null check (shared_credit between 0 and n),
    recorded_at timestamptz not null default now(),
    primary key (source, round, provider, agent_model, effort, role, category)
  );
  ```

  - It is global, not per workspace, because a benchmark measures models, not a user.
  - `measured-seed.json` is upserted by the same ingest function when the API starts, so a fresh database has the existing rounds and a re-run changes nothing.
  - Rows are keyed per round, so a round is replaced, never double-counted.

- **`usage/prices.ts` reads prices from the cards:** `priceFor` looks up the card by `match`, so one table serves estimates and Jev (with `cacheOutsideInput` for Z.ai).

### Compact card text for Jev

Jev is a small, fast model, and every option criterion is text it reads, so each option gets one line of at most **160 characters**. `cardText(card, stats, category)` builds it, and a unit test checks the budget for every card and every category. The pieces are, in order:

1. the label
2. the tier
3. the speed
4. the input and output price
5. the blurb
6. at most one measured stat

The line is cut at whole pieces from the end, never mid-word. Real output:

```
Haiku 4.5: small tier, fastest, $1/$5 per M; fastest, cheapest; quick fixes, sub-agent work; bench fix 6/6 ~$0.02 11s   (117)
Sonnet 5: mid tier, fast, $2/$10 per M; everyday coding and agentic tool use; bench fix 24/24 ~$0.08 27s               (104)
Opus 5.5: top tier, moderate, $4/$20 per M; long agentic coding, large refactors, planning; bench plan 10/10 ~$0.17 37s (119)
Fable 5.1: frontier tier, slower, $10/$50 per M; hardest long-horizon work; slow and costly                            (91)
6 Sol: mid tier, fast, $2/$10 per M; complex coding and agentic work                                                   (68)
```

Rules for the measured piece:

- **Minimum sample.** A stat is shown only when n ≥ 3 for that model, effort-agnostic role group and category.
- **Role groups.** Builder and direct rows are one group, Architect rows are plan, and Critic rows are review.
- **Freshness.** A stat is shown only when it was recorded against the card's current label (see Stale data).
- **Which category.** The intake's `tier` question has no category yet (it is asked in the same call as the intent), so the category with the most samples is used.

Where the text goes:

- **Intake** (`advisor/intake-questions.ts`, `tierQuestion`): each option of the observed `tier` question (small, mid, top of the chat's provider) carries the model's card line (`modelOptionText`). The adapter's `label: description` is used only when there is no card.
- **Settings → AI providers → Models:** the "What Jev reads" disclosure shows the same line (`model-cards/view.ts`).

Pinning and privacy:

- **Pinned keys.** `intake-questions.test.ts` pins the criteria text, as JEV.md requires for any new field sent.
- **Privacy.** No new data leaves the machine: cards are public vendor facts and aggregate benchmark numbers.

### Tiers from cards

How tiers are assigned (explicit per card in `vendor-cards.json`, reviewed with each price change):

- **frontier:** the vendor's most capable model, positioned for the hardest or longest-running work, and priced at least twice the vendor's recommended default for complex work.
- **top:** the vendor's recommended default for complex or agentic coding work, or an older generation's flagship.
- **mid:** the vendor's everyday coding model.
- **small:** the vendor's fastest and cheapest model.

| Card                 | Tier         | Why                                                                                                                                                                                                                                                                                       |
| -------------------- | ------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Fable 5.1            | frontier     | "Most capable model open to all customers"; the choosing guide says to move to it when Opus at `xhigh` or `max` falls short; $10/$50, 2.5x Opus 5.5                                                                                                                                       |
| Opus 5.6             | top          | "Start with Claude Opus 5.6 for most workloads"; $4/$20                                                                                                                                                                                                                                   |
| Opus 5.5             | top          | The recommended default until Opus 5.6; $4/$20                                                                                                                                                                                                                                            |
| Sonnet 5.6, 5.5      | mid          | "The best combination of speed and intelligence" (5.6); $2/$10                                                                                                                                                                                                                            |
| Sonnet 5             | mid          | "speed and capability for everyday coding"; $2/$10                                                                                                                                                                                                                                        |
| Haiku 5.5            | small        | "Fastest"; "for high-volume, latency-sensitive tasks such as classification, extraction, and routing"; from $0.10/$0.50                                                                                                                                                                   |
| Haiku 4.5            | small        | "fastest", lowest price; $1/$5                                                                                                                                                                                                                                                            |
| **6 Astra**          | **frontier** | "Our most capable model, built for the hardest end-to-end work"; $10/$50, the same as Fable 5.1 and 5x 6 Sol. The Codex docs recommend 6 Sol for "everyday coding and sophisticated tasks", so Sol is OpenAI's default for coding work and Astra sits above it, as Fable does above Opus. |
| 6 Sol                | mid          | Codex's everyday coding model; $2/$10, the same price as Sonnet 5                                                                                                                                                                                                                         |
| 6 Luna               | small        | "most efficient"; $0.10/$0.50                                                                                                                                                                                                                                                             |
| GPT-5.6 Sol, GPT-5.5 | top          | older generations' flagships at $4/$20 and $5/$30, under half of Astra's price; not offered by Codex today                                                                                                                                                                                |
| GPT-5.6 Terra        | mid          | "balance intelligence and cost"                                                                                                                                                                                                                                                           |
| GPT-5.6 Luna         | small        | "cost-sensitive, high-volume"                                                                                                                                                                                                                                                             |

What follows from the table:

- **Codex has no top tier today.** Its ladder is 6 Luna then 6 Sol. So Codex's rule-based top tier (the Critic's fallback and escalation) is 6 Sol, and Codex runs 6 Astra only when the user pins it.
- **Codex's own adapter default is 6 Astra.** The effective default (next section) replaces it with 6 Sol, so an unpinned Codex chat never runs Astra by accident.

The lookup:

- **Lookup.** `modelTier(model)` looks the card up (`match.ids` first, then an exact `match.labels` hit) and returns small 0, mid 1, top 2, frontier 3.
- **Label mismatch.** An id match whose live label differs from every card label (say `sonnet` becomes "Sonnet 5.5") counts as **no card**.
- **Fallback.** With no card, the old regex is the fallback, so unknown or renamed models keep today's behaviour. `tierInfo` reports which one decided (`'card' | 'pattern' | 'none'`), and Settings → AI providers → Models lists models with no card. The regex never returns frontier.
- **Frontier stays off the automatic ladder.** `tierLadder`, `topTier`, `middleTier` and `oneTierUp` use small, mid and top only. So neither escalation nor a rule ever moves to a frontier price.
- **`notPricier`.** It uses card tiers first, then compares card prices when tiers are equal (so `gpt-5.6-sol` is pricier than `gpt-6-sol`).
- **Several models in one tier.** When a provider offers more than one card in a tier, the ladder takes the first in the card file's order (newest generation first).

### Effective default model

Codex's adapter reports 6 Astra (frontier, $10/$50) as its default, so every unpinned Codex chat, and every Codex run that falls back to the "agent default", ran the most expensive model. The effective default now comes from the cards.

- **The rule.** `effectiveDefaultModel(provider, snapshot, cards)` (pure, in `model-cards/`) works in this order:
  1. The first of the provider card's `everydayModels` that the snapshot offers and that is neither legacy nor retiring. Codex's list is `gpt-6-sol`. Claude's is `claude-opus-5-6`, then `claude-opus-5-5`, for an organization that has not turned 5.6 on (Enterprise starts with it off) and for Claude Code before 2.1.354. The list names cards, so it finds a model under an alias or a full id, and under the name the Anthropic API gives it ("Claude Opus 5.6").
  2. Otherwise the adapter's default, unless it resolves to a frontier or retiring card.
  3. Otherwise the highest non-frontier, non-retiring model on the provider's ladder.
  4. Otherwise the adapter's default as today (no cards match).

  A provider without cards keeps the adapter default.

- **Where it applies.** Once, in `getCapabilities` (`persistence/chat-settings.ts`), so cached rows get it too. The snapshot keeps the adapter's value as a new optional `agentDefaultModel`, and `defaultModel` becomes the effective one. Every reader then follows without its own logic:
  - the run settings in `api/routes.ts`, which send the model explicitly, so the adapter never falls back to Astra
  - the composer picker (`model-options.ts`)
  - Provider defaults (`ProviderDefaults.tsx`)
  - the connection default chosen at setup (`persistence/setup.ts`); an existing connection's saved model is left alone
- **A refused model.** Claude can list Opus 5.6 and still refuse it, when the organization does not keep data for 30 days. `provider-failures.ts` reads that message as a rejected model, so the turn runs again on Opus 5.5 if it had not started work, and new chats stay on Opus 5.5 for that sign-in. Claude's `default` row and the row it stands for are refused together, and so are an alias and the full id of one model (`opus` and `claude-opus-5-6`), so the second try and later chats do not land on the same model; a refused long-context id (`[1m]`) leaves the plain one alone. The group is saved in one write (`markModelsRejected`), and only when the connection was last verified before the turn started, so a turn that outlives a reconnect does not mark models for the new sign-in. The adapter describes `default` with the bare family name ("Opus"), so `namedModel` (`model-access/everyday.ts`) takes the name from the row with that alias. A chat or connection that asked for the full id (`claude-opus-5-6`) while Claude ran the alias gets both ids refused. When no Opus 5.5 row is listed, Spark adds one after the refusal, because Claude Code accepts a full id it does not list; the retry, new chats, the picker and Provider defaults use it, and reconnecting Claude Code, which reports no model list, keeps it as the saved default until it retires. If Claude refuses Opus 5.5 too, or keeps running 5.6 when asked for it, that turn fails and later ones use the nearest usable model (Sonnet 5.6).
- **Chats with no pick.** While Claude lists its own `default` row, a chat that picked nothing sends `default`, and Claude Code resolves it for the account: Opus 5.6 on most plans, Opus 5.5 on Enterprise until the organization allows 5.6. `everydayModels` decides when that row is absent or refused, for an API-key connection, and for the default the picker names.
- **A saved pick.** Spark never rewrites one. A saved `claude-opus-5-5` stays Opus 5.5. A saved alias (`opus`, `sonnet`) means the newest model of that family, so it becomes 5.6 when Claude Code is updated. Claude Code 2.1.353 offers the 5.5 models only as those aliases, so a pick of "Opus 5.5" made there moves too; the What's new entry says so.
- **The fast tier.** `providers/fast-tier.ts` works the same way for Ask Spark and meeting questions: `claude-sonnet-5-6`, then `claude-sonnet-5-5`.
- **Picker.** The effective default is labelled "6 Sol (default)" in the model picker and in Provider defaults. Astra is listed as "6 Astra" with no default mark.
- **Records.** `runs.used_model` is recorded as usual from the applied session settings, so a run that used the effective default reads `gpt-6-sol`.
- **Astra stays reachable** by pinning it in the picker or Provider defaults.

### Benchmark runner writes measured stats

- **When.** `scripts/bench` already writes `docs/benchmarks/<date>.json` with every agent's provider, model, effort, role, cost and duration. It runs against an isolated test database, so stats are written in a separate step, not in-run.
- **How.** `ingestBenchmark(db, file)` (`apps/server/src/model-cards/ingest.ts`, pure grouping plus one upsert):
  - maps each task to a category (a `category` field on each `BenchTask`, replacing the mapping table above)
  - maps each agent's model to a card
  - groups rows, and upserts per round
- **Entry points.**
  - `pnpm bench:ingest <file…>` runs it against `DATABASE_URL`.
  - `bench:harness` calls it at the end unless `--no-ingest` is passed.
  - The seed file is regenerated from all ingested rounds with `pnpm bench:ingest --write-seed`.

### Settings → AI providers → Models

- **Where.** A "Models" section in `SettingsDialog` (a tab next to Usage), read from `GET /api/model-cards`: the cards for connected providers, their stats and staleness.
- **Per provider:**
  - the provider card (Do, asks, sandbox, resume, review, cold start, cost source)
  - a list of model cards: label, tier chip, speed, price, context and max output, efforts with the default, strengths, weak spots, and sources with their checked dates
- **Measured.** Each card has a small table by category (n, pass, mean cost, mean wall, rounds). n < 3 is labelled "anecdotal", and a model with no rows says so.
- **"What Jev reads".** A disclosure per card shows the exact compact line and its character count, and the provider line.
- **Accessibility.** Tier and staleness chips use semantic theme tokens, text is never shown by colour alone, and the section is a keyboard-navigable list. It must pass `pnpm a11y:contrast` in all themes and has a hermetic browser test using the fake capability snapshot.

### "Why this model" in the dispatch tooltip

- **What it shows.** The advice or route tooltip gains one line per pick, for example:
  - "Why Sonnet 5: rule trivial → middle tier · mid tier · Jev would have used Opus 5.5"
  - "Why Opus 5.5: pinned in this chat as the orchestrator's model"
- **Where it comes from.** `model-cards/why.ts` (`whyLine`) builds it from the stored route decision: the pick, the rule, the card's tier, any floor or retiring note, and Jev's observed pick (`autoWouldUse`). `DispatchLine` lists every route's why line in its tooltip, named by crew member.

### Stale data

- **Vendor facts.** `checkedAt` is per source.
  - After 60 days Settings shows "Checked N days ago", and the card stays in use.
  - After 120 days the price and blurb are dropped from Jev's line (label, tier and speed stay), because an old price is worse than none.
  - `pnpm model-cards:check` (`scripts/model-cards-check.ts`, logic in `model-cards/check.ts`) runs inside `pnpm check` against today's date. It prints a WARN for every provider or model card whose oldest source is over 60 days old and still exits 0; over 120 days it FAILs. There is no automatic network refresh, because vendor pages are HTML and change shape.
- **Retirement.** A card is retiring from 30 days before its `retiresNotBefore` (`cardRetiring`). From then the harness never picks it for any role, provider and chat defaults skip it, Settings → AI providers → Models tags it "Retiring <date> · not used by the harness", and Jev's line adds "retiring". A user can still pick it for a chat, with a "retiring on <date>" note on the route. Haiku 4.5 (October 15, 2026) and GPT-5.5 (October 14, 2026) are retiring as of September 28, 2026.
- **Retired.** A card is retired from the day after its `retiresNotBefore`, or whenever it has `"retired": true` (`cardRetired`, `retirementState` in contracts). A retired card is still counted as retiring, so the harness never picks it. The wording changes everywhere: Settings → AI providers → Models and the chat model picker say "Retired <date>", the details say "Retired <date>", route and floor notes say "retired on <date>", and Jev's line drops the blurb and ends in "retired".
- **The check reminds, the date decides.** Retirement needs no edit to take effect: from the day after `retiresNotBefore`, `retirementState` returns `retired` everywhere (floor, defaults, picker, Jev), so nothing waits on the card being marked. `pnpm model-cards:check` prints a WARN (not a FAIL, since September 30, 2026) for any card whose `retiresNotBefore` has passed while it has no `"retired": true`: from October 15, 2026 for GPT-5.5 and from October 16, 2026 for Haiku 4.5. When convenient, set `"retired": true`, rewrite its blurb, strengths and weak spots in the past tense, re-check `checkedAt`, and update the browser specs that freeze the clock at September 29 and expect "Retiring Oct 15" (`models.spec.ts`, `permission-modes.spec.ts`), because `"retired": true` wins over their frozen clock.
- **Label drift.** A capability snapshot label that matches no card label means the card is not applied (tier falls back to the pattern), and Settings shows "No card for Sonnet 5.5" under the provider's table, where the model is a row marked "No details yet" in a "No card yet" group. This covers aliases such as `sonnet` and `opus[1m]` moving to a new model.
- **Aliases name no generation (October 11, 2026).** No card lists an alias (`sonnet`, `opus`, `haiku`, `default`, with or without `[1m]`) in `match.ids`: an alias reaches a card only through the label the adapter lists it under. A chat pinned to an alias sends the alias to the adapter as typed, and the adapter resolves it; Spark sets no `ANTHROPIC_DEFAULT_*_MODEL` for Claude, so it no longer forces the 1M window on an alias (the "is using a 200K context window" note still says when an account runs short). When the session reports an alias as its model, the id in the usage update is recorded as the model that ran, and a note is added only when that id is outside the alias's family (the cards whose id carries the alias as a word). A pin the adapter no longer lists is sent to Claude as typed; for an agent that resolves no names the turn runs on the default with the model-switch note. Runs carry `usedModel`, and the composer, the rail and Agent TV name that model. Benchmark rows recorded under an alias are skipped on ingest; rows already in `measured-seed.json` keep the card id they were ingested with.
- **Measured stats.**
  - Only rows recorded under the card's current label count; `agent_model` plus `measured_on` against the card's first `checkedAt` decides this.
  - Rows older than 90 days are shown in Settings but left out of Jev's line.
  - Only a new round replaces them.
- **Models without cards** (for example a new Codex model) keep today's behaviour everywhere: `label: description`, the regex tier, and no stats.

## Code

- `packages/contracts/src/model-cards.ts`: the schemas and the `GET /api/model-cards` view.
- `apps/server/src/model-cards/`: `cards.ts` (loading, provider-scoped matching, retirement, `effectiveDefaultModel`), `card-text.ts` (Jev's lines, stat selection, staleness), `ingest.ts` (bench rounds and the seed), `check.ts` (`pnpm model-cards:check`), `view.ts` and `why.ts`.
- `orchestration/tiers.ts`: `modelTier`, `tierLadder`, `topTier`, `middleTier` and `oneTierUp` take the provider and use the card, with the regex as the fallback; `tierInfo` reports the source.
- `persistence/model-stats.ts`, `api/model-card-routes.ts`, migration `0030_model_stats.sql`.
- Web: `apps/web/src/models/` (Settings → AI providers → Models).

## Open questions

None at the moment.
