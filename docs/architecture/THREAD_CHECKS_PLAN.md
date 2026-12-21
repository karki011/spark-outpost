# Check each thread: build plan

> **Status: planned, not built.** Agreed in a planning session on 2026-12-20. It builds on the threads work in the Hermes borrowings PR (the completion nudge, `spark_thread_result` and **Ready for review**), so it branches from that PR once it lands. Mocks: `docs/design/mocks/thread-checks-mock.html` (light and dark PNGs beside it).

## What we are building

When a thread finishes a task that changed code, Spark has a **different model** review that thread's work before the camp conversation gets its report. Problems that should block merging go back to the thread for **one fix round**, then the reviewer confirms. The report carries the verdict. The camp conversation shows the whole job as a live progress card: **Build → Check → Fix**, one row per thread.

Today a thread's report says "Written by the thread's agent, not checked by Spark." After this change, a code thread's report says who checked it and what they found.

## Owner decisions

| Topic           | Decision                                                                                       |
| --------------- | ---------------------------------------------------------------------------------------------- |
| Reviewer model  | Always a different model from the one the thread used. Never the same model in a new session.  |
| Default         | On, for threads whose task changed code. Threads that changed nothing are not checked.          |
| Fix rounds      | One. Then a confirming check of the same findings, which never starts another fix round.        |
| Merging         | Unchanged: Spark never merges and there is no one-pull-request mode.                            |
| Progress view   | A live card in the camp conversation with a sheet for detail, on the Mac and on phones.         |

## Decided in planning (owner to confirm)

| Topic                    | Decision                                                                                                                                                                                                                                                                                                             | Why                                                                                                                                        |
| ------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------ |
| Report timing            | The camp conversation gets one report, after the check settles, with the verdict in it. While checking, the thread is not yet "reported".                                                                                                                                                                            | One report per task, never a report and then a correction. Dependants never build on work that is about to change.                         |
| Held and stacked threads | Wait for the check, including the fix round, before they start.                                                                                                                                                                                                                                                      | A stacked thread branches from its parent's head; starting it before the fix round would miss the fix.                                    |
| Status while checking    | **Working**, with the line "Checking with <model>". No sixth status.                                                                                                                                                                                                                                                 | The status vocabulary is shared by every surface (THREADS.md §9); the line says what kind of work.                                       |
| What is checked          | The run's own end snapshot (the end ref `projects/snapshot.ts` already writes), diffed against the thread's base commit. Uncommitted work is included.                                                                                                                                                              | Threads often have no commit or pull request yet; the snapshot is fixed, so the reviewer never races the user or the fix round.          |
| Where it runs            | A read-only review run in a hidden chat, on a detached worktree at that snapshot, through the same route flag as Reviews page runs (`reviewRun`: asks become refusals, no user MCP servers, plugins or saved sign-ins).                                                                                             | Reuses the review gate that already exists instead of a second one.                                                                       |
| Blocking findings        | `[Critical]` and `[High]` in the existing findings format (`REVIEW_FINDINGS_ASK`). `[Medium]` and `[Low]` are listed in the report and never sent back.                                                                                                                                                             | The fix round is for what should block merging, not style.                                                                                 |
| When the check can't run | The report goes out as today, with "Not checked" and the reason. A check never blocks a thread forever.                                                                                                                                                                                                              | The check adds confidence; it must never cost the user their report.                                                                       |
| Cost                     | Shown on the card, in the sheet and in the report. No budget or cap.                                                                                                                                                                                                                                                 | Consistent with "measured and shown, never capped".                                                                                        |

## How it works

### 1. Deciding to check

When a thread's task turn ends, the delivery pass builds its report as today (`settleOrReport` in `threads/delivery.ts`, `reportOf` in `threads/reports.ts`). Before sending it, a pure decision `checkPlanFor(facts)` returns `check`, or `skip` with a reason:

- **Check** when the setting is on, the turn succeeded (not stopped, not failed), and the task changed code: kept changes recorded for the run, or commits or uncommitted changes on the thread's branch since its base (`branchWork`).
- **Skip, silently** when the setting is off or nothing changed. The report reads as today.
- **Skip, with a reason** ("No other model is connected", "The thread reported blocked") when a check would have applied but can't or shouldn't run.

A thread whose report says **blocked** is not checked: it goes straight to the camp conversation, since the lead must act on the blocker first.

### 2. Picking the reviewer

`reviewerFor(thread, connected, cards, setting)` is pure and returns a provider and model, or nothing:

1. The model chosen in **Settings → Chats & autonomy → Check each thread → Reviewer**, if one is chosen, connected, and not the thread's model.
2. **Automatic** (the default): a connected provider other than the thread's, taking its model with the strongest `review` card at tier `top` or `frontier`.
3. Otherwise, another model of the thread's own provider, preferring a higher tier than the thread's.
4. Otherwise nothing, and the report says "Not checked · no other model is connected".

Jev is never a reviewer: it never runs chats (`advisorCatalog`). The thread's model is read from `threads.started_with` and the run's `ranModel`, so a model changed mid-thread is still compared correctly.

### 3. The check run

A `thread_checks` row is written first (see Data model), then the delivery pass starts the run:

- A hidden chat of the existing test-run kind, its worktree detached at the run's end snapshot.
- The prompt carries the task, its **Done when**, the thread's report (Changed, Proof, Risks), the diff range, and `REVIEW_FINDINGS_ASK`. It asks the reviewer to judge the work against **Done when** and to say whether the Proof actually shows it, and to end with `Verdict: pass` or `Verdict: findings`.
- The reviewer's agent runs in Ask mode with the review gate, so it can read and run read-only commands such as tests that change nothing, and every ask becomes a refusal.
- The findings are parsed with `reviewFindingsIn` and stored on the row. A reply with no Verdict line and no findings counts as `pass` only if the reply says nothing was found; otherwise it is "Not checked · the reviewer gave no verdict".

### 4. The fix round

When there are blocking findings:

- Spark sends the thread a new ask of kind `check_findings` with no sender ("Spark"), always queued, never steered (it joins `ALWAYS_QUEUED`). It lists each blocking finding with file, line and the reviewer's suggested fix, and asks the thread to fix them or explain why one is wrong, then end with its report.
- The fix turn runs in the thread's own mode and level. Like every message from Spark or another chat, it is not the user's message: it never authorises a push or pull request by itself.
- When the fix turn ends, its report is built (the completion nudge applies), and Spark runs the **confirming check**: the same reviewer, the fix turn's end snapshot, and only the original blocking findings, each judged `fixed`, `not fixed` or `disputed accepted` (the thread explained it and the reviewer agrees).
- There is never a second fix round. Findings still open are listed in the report as **Open**.

### 5. The report and the wrap-up

The report gains a **Check** part (`threadReportSchema.check`, optional):

| Verdict             | Report line                                                  | Row line               |
| ------------------- | ------------------------------------------------------------ | ---------------------- |
| Passed              | "Checked by GPT-5.2 · no blocking problems"                  | ✓ Checked              |
| Passed after fixes  | "Checked by GPT-5.2 · 2 problems fixed in one round"         | ✓ Checked · 2 fixed    |
| Open findings       | "Checked by GPT-5.2 · 1 problem still open" and the finding  | ⚠ 1 open               |
| Not checked         | "Not checked · <reason>"                                     | — Not checked          |

Non-blocking findings follow as a short list. The footer becomes "Written by the thread's agent. Checked by <model>." (or stays as today when not checked). The wrap-up adds each thread's verdict and lists open findings first. A thread with open findings is **Ready for review**, not Needs you: the pull request is where the user decides.

### 6. Status and dependants

- While its check or fix round is running, a thread is **Working** with the line "Checking with <model>" or "Fixing 2 problems". `waiting` in `persistence/thread-plans.ts` counts a pending `thread_checks` row as waiting, so the wrap-up waits for checks.
- "Reported" (THREADS.md, decision 4) now means the report was sent after the check settled. Held and stacked threads start then.
- Stop on a thread during its check stops the check run; the report goes out as "Not checked · stopped". Spark pause holds checks the way it holds delivery.

## Data model

Migration `thread_checks`:

| Column                         | Notes                                                                       |
| ------------------------------ | --------------------------------------------------------------------------- |
| `id`                           | Primary key.                                                                |
| `conversation_id`              | The thread. Foreign key, cascade on delete.                                 |
| `task_ask_id`                  | The task this check belongs to. Unique with `round`.                        |
| `round`                        | `check` or `confirm`.                                                       |
| `state`                        | `pending`, `running`, `done`, `skipped`, `failed`.                          |
| `reviewer`                     | jsonb: provider, model, label.                                              |
| `run_id`, `chat_id`            | The review run and its hidden chat.                                         |
| `snapshot_ref`, `base`         | What was checked.                                                           |
| `findings`                     | jsonb, validated with the contracts schema on read.                         |
| `verdict`, `reason`            | `pass`, `findings`, `fixed`, `open`, `not_checked`; the reason text.        |
| `tokens`, `cost_usd`           | Summed from the run when it settles.                                        |
| `created_at`, `finished_at`    |                                                                             |

Also: `profiles.check_threads boolean DEFAULT true` and `profiles.thread_reviewer jsonb NULL` (null means Automatic), following the `suggest_as_you_type` pattern; `chat_asks.kind` gains `check_findings` (the CHECK constraint needs the migration); `threadReportSchema` gains the optional `check` part.

## Restart, duplicates and failure

- The unique key (`task_ask_id`, `round`) means a restart or a second pass never starts a second check.
- The delivery pass claims pending rows with `FOR UPDATE SKIP LOCKED`, like jobs.
- The review run is an ordinary job: lease recovery marks an interrupted one `outcome_unknown`, and the check settles as "Not checked · the check was interrupted". The report then goes out.
- A reviewer that hits a usage limit: if the usage-limit wait from the Hermes borrowings PR applies to review runs, the check waits once; otherwise "Not checked · usage limit".
- A deleted or archived thread cancels its pending check.
- The confirming check is skipped, and the open findings reported as open, if the fix turn failed or was stopped.

## The progress card

Shown in the camp conversation's transcript where the lead started threads (it replaces the "Started N threads" line for that turn; the line stays for turns with no checks enabled). Data: a new activity snapshot `thread_progress` keyed per starting turn, rewritten by the server on each thread or check change (`threads_changed` already reaches the client), so the card updates live without polling.

- **Header**: the job's name (the lead's summary of the split), "N threads · M working", elapsed time, tokens and cost so far.
- **Stage**: the current stage as a heading with a count ("Check · 3/5") and "Up next: Fix" beneath.
- **Rows**: one per thread with its status mark and word, its stage line ("Checking with GPT-5.2", "Fixing 2 problems", "✓ Checked · 2 fixed"), and **Open ›**.
- **Sheet**: tapping the card opens the detail sheet, the same on the Mac (a trailing panel) and on phones (a bottom sheet): each thread's stages with times, reviewer, findings count and cost; **Skip check** on a thread that is waiting for or running its check.
- **Accessibility**: status is never colour alone. The stage dots each carry their word in the accessible name, and the card's own text ("2 checking · 1 needs you") carries the meaning. The card is one live region with polite announcements only when a stage changes.

## Messages between agents, shown as one quiet line

Every message an agent or Spark sends into a chat during this flow renders as one collapsed line in the transcript, the way Claude Code shows "Received message from subagent ›", and expands in place on click or Return:

- In the camp conversation: "Received report from **Thread completion** · Checked · 2 fixed ›". Expanded, it is today's report block.
- In the thread: "Received 2 problems from **Check (GPT-5.2)** ›" for the `check_findings` ask, and "Sent report to **Camp conversation** ›" after its turn.
- The line has the sender's icon, the verb, the sender's name in bold, the verdict as an icon plus a word, and a chevron. It is a button with `aria-expanded`; the expanded body keeps today's "From another chat · not your message" labelling for the agent.
- A line that needs the user (open findings, blocked) is not collapsed: it shows expanded with its reason first.

This also applies to the existing report, reply and wrap-up asks, so every message from another agent looks the same.

## Settings

**Settings → Chats & autonomy → Check each thread**:

- A switch, on by default: "Before a thread reports, a different model reviews code it changed. Problems that should block merging go back to the thread for one fix round."
- **Reviewer**: Automatic (the default), or any connected model. A model the thread used is never used for that thread; the hint says so.
- The section's search index gets "check", "review threads", "second opinion".

## Rules and docs to change, in the same commit as the behaviour

- `.agents/rules/threads.md`: the report is sent after the check settles; Spark sends `check_findings` asks; one fix round is the only count Spark keeps for a thread; "nothing here has a cap, budget or timer" gains that one exception.
- `.agents/rules/orchestration.md`: a code thread's Proof is checked by a different model when the setting is on.
- `.agents/rules/reviews.md`: thread checks are not Reviews page reviews; that file's "three settings and no others" stays about the Reviews page.
- `docs/architecture/THREADS.md`: §1 (new decisions), §6 (the new ask kind), §7 (the Check part, footer, wrap-up), §9 (Working while checking), §10 (`thread_checks`), §11 (routes), §14 (remove nothing; add what is still not built).
- `docs/guide/threads.md`, `thread-reports.md`, `split-into-threads.md` and the Settings reference; one `docs/guide/whats-new/` file.

## Build order

One pull request, in this order so each step is testable alone:

1. **Data and decisions**: migration, contracts, `checkPlanFor`, `reviewerFor`, settings switch and reviewer picker. Unit tests for both pure functions.
2. **Check run**: snapshot worktree, review prompt, findings parsing, the report's Check part and footer, delivery-pass ordering (report after check), dependants waiting. DB tests for restart, duplicates and Stop.
3. **Fix round and confirming check**: the `check_findings` ask, queued delivery, confirm prompt, open findings in the report and wrap-up.
4. **Progress card and sheet**: the `thread_progress` snapshot, the card in the transcript, the sheet on Mac and phone, **Skip check**. Browser specs for the card, the sheet, keyboard and VoiceOver names, and phone width.
5. **Docs and rules**: everything in the list above, and `pnpm docs:screenshots` for the card.

## Tests

- **Pure**: `checkPlanFor` (each skip reason, blocked report, nothing changed); `reviewerFor` (chosen model, Automatic across providers, same-provider fallback, none available, thread's own model refused, model changed mid-thread); verdict parsing (no Verdict line, empty findings, only Medium and Low).
- **DB**: one check per task under concurrent passes; restart while `running` settles as Not checked and the report is sent; Stop during check; deleted thread cancels; dependants start only after the report; the wrap-up waits for checks; the fix round's ask is queued, never steered; the confirming check never starts a second fix round.
- **Browser**: card stages and rows update live; sheet opens from the card with keyboard and closes with Escape; accessible names include status words; phone width; **Skip check**.
- **Authority**: a `check_findings` turn cannot authorise a push or pull request at any level.

## Not in this plan

- Merging threads into one pull request, or any merge by Spark.
- More than one fix round, or a fix round for non-blocking findings.
- Checking chats the user started, Ask turns, or threads that changed no code.
- A per-camp or per-thread budget for checks.
- Reusing the Reviews page's `github_reviews` table: thread checks are keyed to the task, not to a GitHub head.
