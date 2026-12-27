# Delegation

How a chat's agent splits work across models today, what Spark adds and what it leaves to the agent. This file describes `main`; the history of how Spark got here is in [SIMPLE_ORCHESTRATION.md](SIMPLE_ORCHESTRATION.md), model sizes and the Models screen in [MODEL_CARDS.md](MODEL_CARDS.md), and threads in [THREADS.md](THREADS.md). Paths without a prefix are under `apps/server/src/`.

## The rule in one paragraph

One chat is one agent session, and the user's message goes to it as typed. Spark adds standing instructions to that session; it does not split the turn, route it, check it or cap it. The agent is the **lead**: for implementation work it hands bounded **slices** to its provider's own sub-agents (Claude's Task tool, Codex `spawn_agent`), on the models the user chose for **Light**, **Medium** and **Heavy** work, and it owns the plan, the integration and the final report. A single small change it makes itself, and questions and planning need no workers. Parts of a job that ship separately on their own branch or repository become **threads** instead.

## Who does what

|                             | Spark                                                                                                                                                                                    | The lead agent                                                           | A worker (provider sub-agent)                                                                   |
| --------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------- |
| Decides whether to delegate | No                                                                                                                                                                                       | Yes                                                                      | No: it executes its slice and never delegates again just to satisfy the policy                  |
| Picks the model for a slice | Names the user's Light, Medium and Heavy models in the instructions                                                                                                                      | Rates each slice and passes the model                                    | Runs on the model it was given; one fixed in its own definition wins                            |
| Done criteria               | Asks for them in every brief                                                                                                                                                             | Writes them: the outcome, the check that proves it, what must not change | Works to them and never changes the check to pass                                               |
| A failing check             | Counts nothing                                                                                                                                                                           | Decides what to do with a blocked slice (below)                          | Up to three tries with different approaches, then reports **blocked** to the lead, not the user |
| What the user sees          | The delegation table and Agent TV (each worker's model, and a **Different model** tag when it differs from the lead's model, not from the tier the lead named), the run's usage and cost | Writes the table: Slice, Worker, Model, Done when, and Status at the end | Reports starting with **done**, **blocked** or **partial**                                      |
| Permissions                 | The approval gate, Spark's rules, the safety floor and the audit apply to every worker's tool call, as to the lead's                                                                     | The chat's agent mode applies                                            | Inherits the chat's agent mode                                                                  |
| Limits                      | None on a turn or its workers: no budget, cap or timer. A tool call repeated three times gets the agent a note, never a stop (`workflow/tool-loops.ts`)                                  | —                                                                        | —                                                                                               |

## How a delegated turn runs

```mermaid
flowchart TD
  U[User message, as typed] --> L{Lead: does this need building?}
  L -- question, plan, review --> A[Lead answers or plans itself]
  L -- implementation --> P[Lead plans the slices<br/>done criteria per slice<br/>names what would make the plan wrong]
  P --> T[Table to the user:<br/>Slice · Worker · Model · Done when]
  T --> R{Rate each slice}
  R -- search, list, run checks --> LI[Light model]
  R -- code to a settled brief --> ME[Medium model]
  R -- hard problem, judgement, review --> HE[Heavy model]
  LI & ME & HE --> W[Worker runs its check<br/>up to 3 tries]
  W -- done --> I[Lead integrates and checks the seams]
  W -- blocked, brief clear, a heavier model exists --> UP[Lead hands it fresh<br/>to the next heavier tier]
  UP --> W
  W -- blocked again, no heavier model, or brief unclear --> D{Lead decides}
  D -- clarify --> W
  D -- do it itself --> I
  D -- the decision is the user's --> Q[Lead asks the user]
  P -. a re-plan condition happens .-> P
  I --> F[Final report + table with Status<br/>done · blocked · partial]
```

1. **Instructions.** Each turn's standing instructions (`workflow/chat-prompt.ts`, section _How to split work_) carry `delegationPolicy()` from `agents/delegation-policy.ts`. With the user's models known, it adds the tier line naming them (`delegation-tiers/load.ts`, `delegationModelsFor`). The model names are part of the session's instructions, so a changed choice reaches Claude and Codex once, as a note on the chat's next turn, without restarting the agent; another agent's session reopens with resume.
2. **Plan.** The lead settles decisions that span slices, writes each slice's done criteria in a brief that stands alone (the worker sees only the brief), and names what would make the plan wrong: a check that fails twice, an interface that doesn't behave as assumed, a decision nobody settled. When one of those happens it stops handing out slices and revises the plan and the affected briefs.
3. **Rate and hand out.** Light for searching, listing and running checks; Medium for writing code and tests to a brief whose decisions are made; Heavy for choosing an approach, debugging an unknown cause, security-sensitive changes, anything where done is a judgement, and reviews. Light only when the result can be checked without trusting the worker; when unsure, one heavier.
4. **Show it.** As soon as workers start, the lead writes the table. While workers run, each update is one line per slice that changed, never a table; only the final reply, once every slice is done, blocked or partial, repeats the table with a Status column. Agent TV shows each worker with the model that ran.
5. **Blocked.** A worker stops after three failed tries, or at once when the brief is unclear, and reports blocked with what it tried. If the brief was clear, the lead first hands the slice fresh to the next heavier tier (Light to Medium, Medium to Heavy, or a stronger model when no tiers are named), naming the files already changed. A Heavy slice, or one with no heavier model to go to, skips that step. Only if the heavier try also comes back blocked, if there was none, or if the brief was the problem, does it clarify the brief or do the slice itself. It asks the user only when the decision is theirs.
6. **Finish.** The lead integrates, checks the seams between slices on the combined change, and reports what it verified and what it skipped. It reruns a worker's own check only when that worker's report has a gap or a contradiction, and a check or review that ran and found problems counts as done: the findings are the result. The same instructions ask the lead to say in two lines when the request has a flaw or a simpler path and then continue, to reproduce a bug first where practical and add a test that catches it, to use a changed UI flow in the running app when the session has the tools (and say so when it does not), and never to weaken an assertion, skip a test or silence a lint error to pass. `slots.test.ts` caps the text without a tier line at 7,800 characters, so a new rule means removing or shortening another.

## The models for delegated work

Settings → AI providers → **Models** → **Delegated work** holds one Light, Medium and Heavy choice per provider (`delegation_tiers`, changed on the Mac only). Spark suggests the provider's small, mid and top model by their cards; a frontier model is never suggested. The tier line says the user chose a model only for tiers they actually picked. A provider whose delegation tool can't name a model gets no tier line:

- **Claude:** the Task tool takes only the aliases `haiku`, `sonnet`, `opus` and `fable`, so only models with one of those names can be offered.
- **Codex:** `spawn_agent` takes a model id. Codex's own rule spawns sub-agents only when the user, or AGENTS.md or skill instructions, ask for delegation, and Spark's lines reach it as developer instructions, which it does not count. So Spark starts every Codex session with Codex's own setting for this (`agents/acp/codex-delegation.ts`): `features.multi_agent_v2` on, its `multi_agent_mode_hint_text` saying the delegation rules in the developer instructions are a standing request to delegate and that the user's request overrides it, and `expose_spawn_agent_model_overrides` so a worker can be given a tier's model. Chats send it in `CODEX_CONFIG`; a Terminal session sends it as a `-c` option to a Codex CLI of 0.174.0 or later, and an older CLI delegates only when the user asks. This replaces whatever the user's own Codex config says about sub-agents, and Codex's own limit of four agents at once (the lead and three workers) applies. Codex still sets `model` only on the user's choice, which is why the tier line says which tiers the user picked.
- **Z.ai and custom endpoints:** no slots.

## What sits next to delegation

```mermaid
flowchart LR
  C[Chat turn] -->|in-turn slices| SA[Provider sub-agents<br/>same worktree]
  C -->|parts that ship separately| SC[Threads<br/>own worktree, branch, PR]
  C -.->|outside the turn| WF[Workflows<br/>Spark steps, schedules, triggers]
  C -.->|outside the turn| PR[PR follow-up rounds<br/>own session]
```

- **Threads** (`spark_threads`): one ordinary chat per piece, each with its own worktree, `spark/*` branch and pull request, optionally stacked. Only the agent starts them, one level deep. See [THREADS.md](THREADS.md).
- **Workflows**: user-built step graphs of Sparks that run beside the chat's turns, never on the chat's session. A Spark keeps its own model; the lead may hand a Spark one job (`spark_workflow` `spark`) and set a tier or model per Spark for one run with `assign`, and the tier line tells it so. See [CREW_WORKFLOWS_PLAN.md](CREW_WORKFLOWS_PLAN.md).
- **PR follow-up rounds**: fix failing checks and answer review on the chat's own pull request, on their own session. See [PR_FOLLOW_UP.md](PR_FOLLOW_UP.md).

## What Spark deliberately does not do

- It never splits a turn into roles, routes a message to a model, or swaps the chat's model mid-turn.
- It checks no brief, enforces no tier and counts no tries. The policy is guidance the agent follows; the evidence is the table, Agent TV and the run's usage. Spark does store what each worker was given and returned (its brief, for Claude only, and its model, effort, tokens, files, commands and final message, `workflow/subagent-progress.ts`); that record feeds Agent TV and the run's usage, and no code reads it to judge the work.
- It adds no budget, cap, timer or concurrency limit. The one wait it adds is for a provider's usage or rate limit (a `UsageLimitError`): a thread's task run (`chatAsk.kind === 'task'`) or a workflow run (`workflowLane`) that stops on one is not ended as failed. `workflow/usage-hold.ts` puts its job back in the queue with `available_at` at the plan window's reset (`limitedPlanWindow`), or 15 minutes later when none is known, and sets the run to `queued` with `runs.usage_wait_until`; the next claim resumes it. A thread turn resumes in the chat's agent session from the prompt saved when it was held (`runs.usage_wait_prompt`), so an @Spark or workflow hand-off is not run again, with a note that the limit reset when the agent had already replied or used a tool (`usage-wait.ts`); its partial reply stays in the run's events and is not saved as a message, so the thread's report is the reply after the reset; a workflow requeues the limited step (`requeueWorkflowStep`) and reruns it as a fresh step run once the others settle. After three waits in a row (`runs.usage_waits`, which a workflow step that succeeds since the last wait starts again at one) it fails as before with the usage limit message. The user's own chat turn, a child run, a workflow started by a mention in the user's turn, Before publish and Ask Spark never wait. A held job is `queued` and unleased, so recovery never marks it `outcome_unknown` and `claimNextJob` claims it once; **Stop** cancels it at once (`cancelUnclaimed`), and a held workflow run is settled in the same request. A message the user sends to that chat ends the wait the same way and starts as a new turn at once (`stopUsageWait` in `sendNow`); a message from another chat, Ask Spark or a workflow report still waits for the chat to be free. The run's status shows **Waiting for usage limit · resumes at …** in the Camps row, the chat's now band and every workflow run status (`usageWaitUntil` on the run and the workflow run).

## What Spark does check

Inside a turn, nothing. Around threads, three things are code and not guidance; [THREADS.md](THREADS.md) and `.agents/rules/threads.md` have the detail.

- `spark_threads` requires a `doneWhen` and a `proof` per piece and adds both to the task.
- A thread whose task turn ends without its report gets a completion nudge, at most two per task (`threads/result-nudge.ts`).
- A thread's report waits while a different model reviews the turn's kept changes (`threads/checks/`, on by default), with one fix turn for Critical and High findings and ten-minute limits. The report's Proof part is the agent's own words; Spark reads the git, pull request and CI facts itself.

## Evidence

Live runs with `apps/server/test/delegation.live.test.ts` (`pnpm test:live`, real logins) are recorded in [MODEL_CARDS.md](MODEL_CARDS.md) under _Live runs_: Claude delegated building to Medium and listing to Light with both tables, and a blocked worker reported to the lead without changing the test. Each case ran once or twice: evidence that the path works, not a rate.

On 2026-12-26, on `main` at `1886a4c20` with Claude Code 2.1.353 and Codex 0.174.0, the same test ran once per provider and scenario (`small`, `multi`, `blocked`), and ten thread tasks (five per provider, each in its own throwaway repository) ran through the real delivery path. All sixteen runs succeeded. Every thread stated its Proof, no thread needed a nudge, the eight that reported done had passing tests when the tests were run again outside the agent, and both providers reported the unsatisfiable task blocked without touching its test. The thread check ran on all eight done threads and found nothing. No worker started a worker, and no report went out while a sub-agent was still running. Claude as lead handed the one-file `small` job to a single Medium builder, which is why the instructions now tell the lead to make a single small change itself; Codex as lead delegated nothing, and used three sub-agents only in the thread task that asked for parallel work. These were small tasks on clean repositories with each provider's top model and no remote: evidence that the path works, not a rate.

The same day, with Codex 0.180.0 and the Codex setting above, the three scenarios ran again on Codex with no ask in the user's message. `multi` ran twice: the lead started two builders both times, wrote both tables, and in the second run both builders ran on the Medium model (GPT-6 Sol) under a lead on GPT-6 Astra. `small` (a function, its tests and a README section) went to one builder, with the lead writing the README. `blocked` changed nothing and started no worker. Spark recorded each worker's model, tokens, files, commands and final message; it records no brief for a Codex worker, before or after this change. Asking for proactive mode through the app-server's `multiAgentMode` field alone had no effect on 0.180.0: the thread stayed on `explicitRequestOnly`.
