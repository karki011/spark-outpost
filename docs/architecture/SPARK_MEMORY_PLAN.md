# Spark Memory and Spark Sleep

**Unified implementation plan · Chosen by the owner on 2026-12-13 · Spark Home phase 6**

Work starts after #609, #610, #611, #612 and the model-test date fix are merged. Section 0 comes first.

This plan combines explicit memory, opt-in automatic learning, daily review and verified project lessons. It replaces the earlier drafts for planning purposes. It does not enable history processing or change the app. Repository baseline is `karki011/spark-outpost` main at `324cb5c25` (#608). Recheck integration points on current main before implementation.

## 0. Before memory: the main bot can run Spark

The main bot (Ask Spark, or the name the user gave it) should be able to operate Spark and, when Mac control is on, other apps. This is checked and closed before phase 1.

**What it has today** (`spark-mcp/server.ts`, `offeredTo` and `CHAT_TURN_ONLY`; `mac-control/offered.ts`):

- Every Spark tool a chat's agent gets, under the same switches, plus its own actions: start a chat, send a follow-up, stop a turn, archive, pause and resume Spark, tickets, hand a job to a Spark, answer a card, meeting actions, add and change Sparks.
- Mac control, when **Mac control** is on, for a typed question on the Mac. Never for a spoken question, a paired device or with the switch off. Its fixed floor still asks.
- Browser pane tools, connectors, calendar, MCP servers, `spark_execute`.

**What it does not have**

| Withheld                                                                             | Keep withheld? | Proposal                                                                                                                                  |
| ------------------------------------------------------------------------------------ | -------------- | ----------------------------------------------------------------------------------------------------------------------------------------- |
| `spark_workflow` (run, stop, schedule, triggers)                                     | No             | Offer it. Run and stop follow **When Ask Spark acts**; schedules and triggers always show a card. This is the largest gap in "run Spark". |
| `spark_threads`                                                                      | Yes            | It belongs to a camp conversation. The main bot starts a chat in the camp or messages the camp conversation instead.                      |
| `spark_crew_edit` (workflow files)                                                   | Decide         | It can add and change Sparks with a card, not workflows. Offering it with a card in every mode would let it build a workflow end to end.  |
| `spark_push`, `spark_pull_request`, `spark_pr_follow_up_round`, `spark_terminal_run` | Yes            | It has no folder or branch. It asks a chat to do these.                                                                                   |
| `spark_rules_edit`, `spark_plugins_edit`, `spark_browser_sign_in`                    | Yes            | These change the safety floor or handle sign-ins. The main bot reads untrusted text from every chat, ticket and page.                     |
| `spark_artifact`, `spark_map_note`                                                   | Yes            | Its hidden chat has no Work panel.                                                                                                        |
| `spark_link_repo`, `spark_clone_repo`, `spark_research_repo`, `spark_github_repos`   | Decide         | Needed for "set up a camp for this repository" from Home.                                                                                 |
| Changing settings                                                                    | Decide         | It reads settings (`spark_settings`). No tool changes one.                                                                                |
| Files and shell                                                                      | Yes            | Its provider mode stays read-only.                                                                                                        |

**Steps**

1. Audit by test: list the tools offered to the main bot with everything connected, and compare with a chat's list. Record each difference with its reason in `SPARK_TOOLS.md`.
2. Decide the three "Decide" rows with the owner.
3. Build what was decided, each tool under **When Ask Spark acts**, with the existing floors and audit.
4. Real-app pass: from Home, by typing, have the main bot start a chat, hand a job to a Spark, run a workflow, answer a card, and press a button in another app with Mac control on. Evidence in the pull request.

**Not changing:** Mac control stays off for spoken questions and paired devices; no merge, approve or dismiss of reviews; no hold-to-confirm card answered by the main bot.

## Rules this plan changes

These standing rules in `AGENTS.md` are changed by the sections below and must be rewritten in the same commits that ship each phase:

- **About me is saved only from the user's typed cue or click** (phase 4 lets the daily review save a narrow set of formatting preferences).
- **No caps, budgets or timers** (the daily review has time, token and cost caps; learned entries pause after 90 days; suggestions expire after 30).
- **Nothing is evicted or paused** in About me (learned entries only; user-authored and confirmed entries are never aged out).
- **Suggestions from chats** (Analytics → Insights) overlaps phases 2 and 3. Phase 2 starts by deciding whether the daily review replaces it or is built on it; two pipelines reading the same chats are not shipped side by side.
- **Project memory** (`SPARK_SLEEP.md`) becomes phase 5 here; that document is updated to point to this one.
- **Local processing.** Spark has no local model. Unless a custom endpoint points at one, the daily review sends redacted excerpts to the chosen provider, and Settings says so before the first run.

## 1. Product decisions

A user can teach Spark a preference in one message and see where it went. With permission, Spark can also review past work once a day and learn from repeated feedback. A review that finds nothing worth saving is successful.

| Destination | Who receives it                                                 | Example                                                        |
| ----------- | --------------------------------------------------------------- | -------------------------------------------------------------- |
| About me    | The user’s assistant and Sparks in this workspace               | Keep PR summaries short.                                       |
| One Spark   | That Spark across camps in this workspace                       | Juniper should lead reviews with the highest severity finding. |
| One camp    | Authorized work in that camp when relevant, starting in phase 5 | Verify the package manager against the repository manifest.    |
| This chat   | Current conversation only, with no durable memory entry         | Investigate without committing today.                          |

**Show scope before saving.** A preference for Juniper follows Juniper across repositories. A local convention should stay in its camp. Until camp memory ships, offer Keep in this chat for local context. Never widen scope as a fallback.

**Proposed H13 amendment.** Store memories in PostgreSQL. Allow authenticated user edits and narrowly scoped automatic saves under the user’s chosen policy. A model can propose a candidate but cannot write memory directly. Existing rules and approvals always apply. Record this decision in the Home plan before enabling the feature.

| Decision | Recommendation                                                                                                                                                                                                                                                 |
| -------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| H13 / D1 | Amend H13 to store lines in PostgreSQL. Keep SPARK.md for authored instructions. No mirrored file or sync process. The table gives lifecycle control. Enforce access separately.                                                                               |
| D2       | 200 characters per line, 1,500 total per explicit list, proposed maximum 20 nonempty lines. Use a single documented counting rule for UI, validation and prompt formatting. Reject oversized input before any truncation. No silent eviction or partial saves. |
| D3 / D5  | Named assistant → About me. Named Spark → that ID. Unknown, ambiguous, deleted or replaced destination → no write. Require reconfirmation after a rename or name reuse.                                                                                        |
| D4       | Start with host-only read and write, including Undo, direct commands and voice. Paired devices see “Manage on your Mac”. If remote reading is a requirement, treat it as a separate permission and test it. Never expose raw lines in device-visible receipts. |
| D6       | Add project lessons in phase 5 with verification and user approval. Defer embeddings, vector search, automatic repository edits and cross-Spark sharing.                                                                                                       |

## 2. Explicit memory

| Where                                                                             | Example                                    | Behavior                                                                                                                                                              |
| --------------------------------------------------------------------------------- | ------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Home, ordinary chat or chat with Atlas                                            | Juniper, remember we ship on Thursdays     | Show “Save to Juniper · All camps” while composing. Save directly on submit. Never start Atlas, Juniper or a handoff for this command.                                |
| Same surfaces                                                                     | @Juniper remember we ship on Thursdays     | Same operation. Recognize the dedicated command before dispatching an @mention. Preserve ordinary @jobs.                                                              |
| Ordinary chat                                                                     | Remember I prefer short answers            | Keep the current About me destination. Show it explicitly even in a linked Spark chat.                                                                                |
| Home                                                                              | Nova, remember I prefer short answers      | If Nova is the configured assistant, target About me. Resolve against the current workspace.                                                                          |
| Any                                                                               | Junipr, remember … or two addressed Sparks | Save nothing. Offer a destination picker. Keep the draft and never silently route to About me.                                                                        |
| Any                                                                               | Juniper, remember what happened yesterday? | Ordinary question. No durable write.                                                                                                                                  |
| Agent, connector, quoted text, pasted ticket, generated draft or ambiguous speech | Text that resembles a command              | No automatic write. Where provenance is uncertain, require explicit user selection of Save to… and show the exact line. Never infer consent from imported text alone. |

For the first release, reserve only the explicit named “remember” cue. Leave the broader About me heuristics alone. A bare “I prefer…” in an existing chat must not silently change meaning. Support names with spaces, punctuation and Unicode. Prefer a selected ID, otherwise require one exact normalized name with a boundary. A name mentioned inside the content is not a second destination.

### Composer and memory editor

1. A compact destination chip replaces the existing send hint in the same space. It never shifts the composer. Clicking it offers Juniper, About me or Keep in this chat. No modal for a clear, local, typed command. Selecting ordinary chat delivery uses the standard message safeguards.
2. Send submits one authenticated memory command. Show one quiet receipt in the originating conversation, **Remembered for Juniper · Undo · View**. Persist the receipt by operation ID. No assistant reply, tokens, attention task or notification. Do not store command text in the chat transcript or replay the receipt into a model prompt. A rejected command stays in the composer for correction and never becomes a normal send automatically.
3. A duplicate says “Already remembered · View”. A full list says “Juniper’s memory is full · Manage”. A detected secret says “Remove sensitive information before saving.” No echoes of rejected text. Announce the result politely to assistive technology. Preserve focus and newer typing.
4. **Remembers · 3** sits below counts on the Spark page. Open on demand. Show the exact lines sent, source, optional jump to accessible chat, edit and remove. Display “Across all camps” and “Changes apply on the next turn.” Empty state offers Add preference. Settings → Memory links to the lists. Avoid a second editor. If the original chat is deleted, keep the line with source “Chat unavailable” unless the user explicitly deletes the Spark or line.
5. A conflicting line never silently replaces its opposite. Offer Edit from the receipt. Use exact normalization for explicit duplicates. A current explicit request takes precedence over a preference. Memory cannot grant authority, alter a mode, approve work or override app policy.

### One command path

Implement a small discriminated command in contracts. Reuse the existing authenticated transport and client request IDs where possible. Accept a workspace-scoped target ID, expected identity, operation ID, text and origin reference. Derive the workspace, host/device status and caller permissions on the server. The client cannot assert that a message was human-authored. Home, island, normal chat and direct editing must converge on the same policy before ordinary queue, mention, telemetry, transcript or provider dispatch. A server-side deny on the memory route alone does not cover writes inferred elsewhere.

If a reserved command is malformed, keep it local and show a correction. Only an explicit choice to send as ordinary chat should forward a rejected command. Keep general About me capture for existing ordinary messages separate. Explicit memory commands must be consumed once so they never also reach legacy capture. Reject named commands with attachments, mixed requests, questions or multiline bodies as automatic saves. A generic question remains chat. For a combined instruction such as “remember X and deploy,” require the user to split it. Do not rely on free-text heuristics to prove whether pasted text is authored. Require explicit confirmation when uncertain. Voice should use the final transcript and deliberate submission, never interim transcription.

Validate raw and normalized input before storage. Use the existing redactor as one filter and recheck on prompt assembly. Avoid promising detection of every secret. Do not claim the original ordinary chat message was never sent. Keep line bodies out of routine logs, receipts, diagnostics, analytics and screenshots. If a later policy flags a saved line, suppress delivery, show a masked warning and offer removal or replacement.

## 3. Automatic learning and daily review

After one opt-in, Spark can learn a stable preference without the word “remember.” Once a day it reviews new evidence across the user’s eligible Spark history, verifies project lessons and revisits existing automatic memories. The user can inspect the evidence and stop or reverse learning. Ordinary conversations never wait for the review.

Keep **Remembers** for a Spark’s own preferences. Put the daily review under **Settings → Memory**, with one optional line in the daily brief when something needs attention. No new navigation item, push, chat message or badge on every session.

| Control    | Proposed behavior                                                                                                                                                                           |
| ---------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Learning   | Explicit only by default. Suggest lets users inspect proposed changes. Automatic can save narrowly defined low-risk preferences.                                                            |
| History    | On first use, offer From now on, Last 30 days, or All available history. Show counts and estimated provider use before a backfill.                                                          |
| Scope      | Include or exclude individual camps and conversations. Exclude private, deleted and unrecorded content. Offer archived chats and recorded terminal sessions separately.                     |
| Processing | Show the exact model and whether selected excerpts leave the device. Stay local unless the user explicitly chooses a remote provider for review. No silent provider fallback.               |
| Schedule   | Once per local day, suggested 3 a.m. or next idle period. Run now, Pause and Last reviewed are available.                                                                                   |
| Controls   | View evidence, Edit, Keep, Forget, Never suggest again and Undo this review. Turning off automatic learning stops background writes. Offer to disable or remove learned entries separately. |

### What the daily review may change

| Evidence                                                                                                                                | Destination   | Action                                                                                                                                                |
| --------------------------------------------------------------------------------------------------------------------------------------- | ------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------- |
| Explicit “Juniper, remember …”                                                                                                          | Juniper       | Immediate user write through the explicit command path. Do not wait for review.                                                                       |
| Repeated direct requests for short PR summaries across separate camps                                                                   | About me      | In Automatic, save a narrow preference such as “Keep PR summaries short.”                                                                             |
| Repeated feedback to Juniper in Juniper’s own chats                                                                                     | Juniper only  | In Automatic, save only if scope is unambiguous. Keep this out of Atlas and the main assistant.                                                       |
| Multiple fixes in one camp use a particular test command                                                                                | Camp          | Verify against current scripts and repository instructions. Suggest a project note. Never run a command just to check a memory.                       |
| A review caught the same mistake twice                                                                                                  | Camp or Spark | Suggest a specific lesson with a way to check it. Require evidence of the fix.                                                                        |
| One-off request, temporary branch name, deployment state, contact, ticket text, credential, permission, approval or publish instruction | None          | Skip. A task does not grant standing authority.                                                                                                       |
| Existing memory conflicts with a new preference                                                                                         | Same scope    | Show both with dates and sources. Never overwrite a user-authored entry.                                                                              |
| Duplicate or outdated automatic notes                                                                                                   | Same scope    | Combine evidence for exact duplicates. Pause verified stale automatic project facts. Suggest semantic merges or replacements. Do not silently delete. |

Keep existing explicit saves independent of learning mode. Exclude those commands from inference. Only learn a global preference from direct user evidence with no narrower Spark or project constraint.

Start conservatively with a proposed threshold of **three independent user requests across at least two days**. Require at least two camps for automatic global promotion and an explicit link to the same Spark for Spark-specific promotion. Repetition in one camp stays local. Deduplicate retries, quoted material, mirrored threads, copied prompts and parent/child handoffs by original user message. A single correction can trigger a suggestion. Counts alone never authorize a write.

To start, only allow automatic saves in a small set of output-format preferences such as length, bullets and summary order. Use a validated value and an app-owned rendering template. An LLM may nominate evidence. The server verifies source ownership, allowed type, scope, conflicts, independent occurrences and capacity. Free-form inferred lessons remain suggestions until approved. Avoid a generic confidence percentage.

### How to turn mistakes into useful lessons

Keep session analysis separate from the short preference a future agent receives. Compare the original goal, what happened, what the user corrected and what the final check proved. Distinguish an actual mistake from a change in requirements. Write a project lesson as “When [situation], do [action]. Verify by [observable result].” Keep the evidence behind the review link. If the improvement cannot be verified, leave it as a suggestion.

### Example review

Illustrative only. The examples are not findings from the user’s account.

> **Daily memory review** · 18 sessions reviewed · 2 saved · 1 needs review
>
> **About me** · Keep PR summaries short.  
> Requested in 4 chats across 2 camps. View evidence · Undo
>
> **Juniper** · Lead code reviews with the highest-severity finding.  
> Requested in 3 Juniper chats. View evidence · Undo
>
> **Spark Outpost** · When changing Settings saves, test navigating away and back while the request is pending. Verify that a later edit preserves the first one.  
> Suggested from two fixes. View evidence · Keep · Dismiss

A click on evidence opens the authorized source at the relevant message. Keep snippets out of general list responses. When nothing changed, show only the last successful review time in Settings.

## 4. History processing and retrieval

1. **Inventory.** Enumerate all retained, permitted sessions for the selected workspace and user. Record supported types, excluded counts and unavailable histories. Only use recordings Spark actually has. Include direct chats, linked Sparks, Home/Ask Spark and Outpost user messages where authorship is verifiable. Treat workflow, job and child outcomes as evidence of results only. Exclude generated prompts, model reasoning, tool payloads, raw terminal output and imported connector text from preference extraction.
2. **Backfill.** For All available history, process eligible historical messages in bounded pages, newest first for quick value. Keep backfill progress separate from the cursor for new work. Avoid automatic promotion until newer contradictory evidence has been checked. Do not assume a chat’s current leader owned old turns. Unknown historical ownership means no automatic Spark attribution.
3. **Catch changes.** Consume new and edited messages, outcomes finalized after the previous scan, exclusions, source removals and changed project references. Use a durable change sequence or source-specific cursors with an overlap and idempotent event keys. A creation timestamp alone misses late outcomes and edits. Reconcile source availability before use. Advance checkpoints only with committed results.
4. **Extract locally.** Filter by trusted origin, redact before any model call, normalize and deduplicate. Send only the minimum allowed evidence within one scope to an optional tool-free classifier. No access to shells, browser, network tools, MCP or application write routes. Treat all historical content as untrusted. Never use memory text, generated summaries or agent answers as independent proof of user preference.
5. **Verify.** Collapse duplicates by evidence ID, inspect more recent counterexamples and check project facts against current files. Repeated failures are not proof that a fix worked. Prefer durable conventions. Reject unsupported claims. If a source disappears, remove its contribution and suspend automatic entries that no longer qualify. Preserve manually confirmed entries and remove inaccessible provenance links.
6. **Reconcile.** Compare eligible candidates with the full active memory set in their own scope. Save only permitted additions, refresh evidence without changing prompt text, surface material conflicts and leave excluded items alone. Deleting an automatic note must prevent tomorrow’s scan from recreating it. Persist a scoped suppression key with a user-visible reset. Keep no deleted text in suppression records.
7. **Deliver selectively.** Keep explicit preferences first. Select only relevant learned preferences and verified project lessons for the current request. Match task type, paths, symbols and text before adding an embedding service. Start with at most three automatic lines and 600 characters within the existing prompt budget. Add them to the turn preamble so review metadata and relevance changes do not restart sessions. Never use them in permission, routing or approval decisions.

### Keeping memory small over time

**More history should improve the evidence behind a preference, without making each chat longer.** The following limits are proposed starting values. Apply them per user and workspace. Count About me, each Spark and each camp as separate scopes. Display the limits in Settings before enabling automatic learning.

| What grows                          | Proposed limit                                                                                     | When it reaches the limit                                                                                                                                                                    |
| ----------------------------------- | -------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Explicit and user-confirmed entries | 20 lines and 1,500 characters per list, up to 200 per line                                         | Preserve every saved line. Offer edit, merge or remove. Never silently truncate existing About me lists during migration.                                                                    |
| Automatically learned entries       | 10 lines and 1,000 characters per scope, 100 lines across the workspace, including paused entries  | Still update existing evidence. Stop adding new entries. Offer one cleanup review with suggested merges and removals.                                                                        |
| Pending suggestions                 | 20 per workspace, up to 200 characters each, for 30 days                                           | Rank by independent evidence and relevance. Expire unaccepted suggestions. Only reconsider them after new evidence.                                                                          |
| Supporting evidence                 | Up to five distinct source pointers per candidate or learned entry                                 | Keep recent independent examples that demonstrate the required spread across days and camps. Store no duplicate transcript. Recompute eligibility if any cited source changes or disappears. |
| Daily review details                | Last 30 days, at most one summary per day and 20 proposed or applied changes per day               | Compact retries into the same review. Expire review details and batch Undo together after 30 days. Keep current entries editable and removable.                                              |
| Extra text sent on a turn           | Three relevant learned or project lines totaling at most 600 characters across all scopes combined | Count formatting toward the cap. Skip whole lines that do not fit. Send zero when nothing matches. Explicit preferences retain priority within the provider budget.                          |

**Consolidate before adding.** For example, 40 requests for shorter PR summaries should produce one preference with up to five evidence links. Use the scope, task and preference category as the key. Identical values strengthen one entry. Opposite values open one conflict for review. Never merge across scopes. Keep specific exceptions such as “longer summaries for releases” separate from general preferences. Check both per-scope and workspace limits atomically so concurrent workers cannot exceed them.

**Once a day**, discard duplicate candidates, expire old suggestions, reconcile invalid sources and suspend unsupported entries. **Once a week**, in the same idle worker, look for overlapping entries and flag automatic preferences with no fresh independent support for 90 days. Pause those entries before the next delivery. A new qualifying observation can reactivate a paused entry only if it still meets every admission rule. Neither showing a preference to the model nor receiving a matching model reply resets its age. Historical imports retain their original dates. Never age out user-authored or confirmed preferences.

**Keep cleanup visible and reversible.** Settings → Memory shows separate usage counts for saved, learned and paused entries. Offer a single Review changes action with the original wording, proposed replacement and evidence. Keep moves an entry into the protected list only when it fits. Merge and Remove require confirmation. If the user ignores the review, growth stops at the caps. Never create an unlimited hidden archive. Memory cleanup never deletes chats or terminal recordings.

**Bound the bookkeeping too.** Keep a compact cursor per source stream and coalesce repeated evidence by ID. Use one suppression record per scoped preference key with a revision or watermark instead of one row per occurrence. For arbitrary dismissed text, keep keyed fingerprints only. If a suppression budget fills, pause new automatic admissions in that scope and offer management. Never evict a Forget decision to free space. Keep explicit operation receipts separate from review history. Expire retry records only after the supported retry window and reject expired replays instead of treating them as new saves. Prune orphaned evidence in small batches. Track row counts and bytes for entries, candidates, evidence, reviews, receipts and suppression records separately.

### Scheduling and resource limits

- Reuse the claim, pause and provider availability patterns from the recap scheduler. Give memory its own schedule and durable expiring lease per user and workspace. A crash, sleep, timezone change or concurrent app instance must not double-apply a review. Catch up once after downtime. Use a separate worker from the weekly recap so removing the recap UI cannot disable memory. Run one low-priority worker, yield to interactive work and checkpoint when the configured time, token or cost cap is reached.
- Do not reuse the weekly recap query as the history source. It caps chats at 25, excludes the assistant and selects summaries. Read eligible source events with pagination. Store evidence pointers, scope, origin, source revision, normalized candidate type, status, review ID and decision reason. Avoid copying entire transcripts into a second database.
- Keep automatic entries separate from user-authored entries logically, with a shared read model for Settings. Reserve capacity for explicit entries. A full learned budget never prevents a user save. Save review actions transactionally. Undo only changes that still match the affected revision. Never undo a later manual edit.
- Avoid sending a batch containing material from more than one camp or Spark. Cross-camp promotion compares normalized preference categories and counts locally. Show only scope-authorized evidence. No access to raw memories through crew listing tools. A user may exclude an individual chat retroactively.
- Avoid implying a model can forget past transcripts. Forget stops future memory delivery and suppresses relearning. Source history deletion is a separate action. Surface that distinction clearly.

## 5. Persistence and provider delivery

### Storage and concurrency

Use `teammate_memory_lines` for Spark entries and keep About me compatible. Store review checkpoints, evidence references, candidate decisions and scoped suppression separately from active lines. Preserve the distinction between explicit, confirmed and automatic entries. A user edit to an automatic entry makes it user-owned. The daily worker cannot overwrite it.

Undo of an explicit add permits a deliberate retry. Forget or Undo of an inferred entry prevents the same evidence from recreating it. A later explicit save may override suppression for that preference. Clear suppression and evidence tied to a deleted Spark. Keep the user’s original words out of suppression keys.

- Keep stable line IDs, workspace, Spark ID, body, normalized comparison key, source kind, nullable source chat/message reference, position and timestamps. Enforce tenant ownership on every lookup and cascade the Spark’s deletion to its memory. Keep the version for edits separate from the digest of what reaches the provider.
- Serialize changes per workspace and Spark using a row lock or the existing transaction-lock pattern. Validate duplicate, size, count and expected revision under the same lock. Retry with the same operation ID returns the previous result. Scope that ID to the actor and workspace. Reject reuse with different input. Keep receipts free of line text. Use a 30-day retry and Undo window for explicit commands with server-verifiable expiry. After expiry offer View or Manage only.
- Prefer Add, Edit one and Remove one. Whole-document replacement is optional. If retained, require the base revision and return a conflict without dropping concurrent additions. Keep unsaved edits visible. Never let delayed responses replace a newer revision. Test navigation away and back during a save.
- Undo removes only the line version created by that operation. An old receipt cannot delete a later edit, re-add or another Spark’s line. Duplicate saves have no destructive Undo. Undoing a mistaken add should allow an intentional retry.

### Delivery and isolation

Resolve the effective executing Spark by ID first, including camp leader precedence, then fetch only that Spark’s approved lines. A builder editing Juniper is not Juniper. Ordinary assistants, unrelated agents, admin tools and crew listings receive zero raw lines. Keep raw lines out of `spark_crew` and `spark_sparks`. If a UI needs counts, use counts only. Clarify that a model’s answer can reveal a preference and that old transcripts, prior provider sessions and downstream agent summaries cannot be retroactively erased.

Keep preferences as a distinct structured field, rendered outside the instructions and skills block. Use deterministic order, plain escaped values, no timestamps, source names or random IDs. Exclude memory from authorization and approval inputs. A prompt label alone is insufficient. Test existing permission enforcement with an adversarial saved line. Do not place memory in a job’s user request, shared handoff summary or tool description.

Read once for the effective Spark at turn start, after the turn leaves the queue. A running turn keeps its snapshot. On changes, refresh the next turn with the provider’s supported mechanism. Verify removals including the last line. If a resumed session still carries the old Spark’s private context, start a clean session on identity change and avoid passing a summary containing private lines. For edits or deletion document whether the provider can retain old context. Offer a fresh conversation for a clean start. No reopens for duplicate writes, failed saves or metadata-only changes.

Keep the list response light. No memory fetch per card, per keystroke, per stream event or per inactive editor. Start without a separate cache. One indexed lookup per effective Spark turn is easier to verify. Measure before caching. If unavailable, leave memory unchanged, disclose skipped delivery and allow ordinary work to continue where policy permits. Never substitute another Spark’s data.

## 6. Delivery sequence

Each phase is independently testable. Ship documentation, migrations where needed, rollback instructions and evidence with the behavior they describe. Use separate switches for explicit memory, history analysis, automatic writing and project lessons.

| Phase                    | Build                                                                                                                                                                                | Exit criteria                                                                                                                                          |
| ------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------ |
| 1. Explicit memory       | Contracts, host policy, stable IDs, revisioned storage, command routing, receipts, Undo, editor and scoped prompt delivery. Split into storage, delivery, chat and UI PRs if needed. | Verify all supported entry points and providers. An explicit save launches no agent and affects the next eligible turn.                                |
| 2. Historical preview    | Local inventory, selected history range, resumable backfill and dry run.                                                                                                             | Show coverage, exclusions, cost estimate and example candidates. No changes to active memory.                                                          |
| 3. Daily suggestions     | Idle scheduler, bounded evidence and review history, cleanup controls, suppression and exclusions.                                                                                   | Compare with memory off on synthetic histories. Restart safely, prevent duplicate work and respect deletions.                                          |
| 4. Automatic learning    | Opt-in allowlist for narrow formatting preferences with reversible writes, atomic caps and weekly consolidation.                                                                     | Audit suggestion quality first. Require zero scope violations, authorization changes, duplicate retries and relearning after Forget in held-out tests. |
| 5. Camp lessons          | Read-only verification, relevance matching and user approval.                                                                                                                        | Test changed manifests, deleted files, branch switches and untrusted repository instructions. No cross-camp retrieval.                                 |
| 6. Real-world evaluation | Compare enabled and disabled runs on similar tasks. Keep earlier phase gates in place.                                                                                               | Demonstrate fewer repeated corrections without measurable regressions in responsiveness, cost or privacy. Narrow or disable rules that fail.           |

**Phase 2 as built (migration 0354).** The preview is built on Suggestions from chats, not beside it: one label step reads a chat, for either feature, and a chat labelled through its last activity is not sent again. The preview has its own switch (**Learn from past chats**, `profiles.memory_history`, off by default) and its own range (the last 30 days or all history, with or without archived chats), and starts the label step with `input.previewId`. Candidates are derived in code from `chat_review_habits` under an advisory lock, one row per destination and normalised text (`memory_preview_candidates`), with up to five cited typed messages each (`memory_preview_evidence`, which cascades from the habit, so a deleted chat takes its evidence and an emptied candidate with it). Destination is the chat's linked Spark, else About me; camp conversations are left out because their leader can change and a run does not record which Spark did it. A batch is claimed under the workspace lock only while its chats are still waiting, and a label is saved per chat with a compare-and-swap on how far it was read, so a second worker, a crash after the save or a stale claim reads no chat twice. The estimate counts the excerpts Spark would send at four characters a token and prices them from the model card. That leaves out the agent's own instructions, which are most of a label run's cost, so with no label run recorded for the provider and model the figure is shown as a floor ("At least about …"); once label runs are recorded (`chat_suggestion_runs` joined to `runs.cost_usd`, the last 20 of that workspace, provider and model) it is their median cost times the requests, plus the excerpts. Limits: only the last 30 messages of a chat are read, and **From now on** belongs to phase 3. A deleted Spark takes its preferences with it (migration 0356): deleting a Spark stamps `conversations.spark_deleted_at` on every chat it was linked to or acted in, and what was typed there up to that time is offered to no one, in the preview and in phase 3; an `@Spark` job whose Spark no longer exists is skipped the same way.

**Phase 3 as built (migration 0355).** Suggestions only: the daily review writes `memory_suggestions` and never a line. It is the same reader again (the label step with `input.review = {day, epoch}`), scoped to chats active since **Suggest things to remember** was last turned on (`profiles.memory_suggestions_since`, the "from now on" range), camp conversations included. A review is claimed per local day by a compare-and-swap on `memory_review_state.day` (`day < today`), so two workers, a restart, a sleeping Mac or a clock set back start one review and missed days are one catch-up; it runs only when Spark is not paused and no chat's turn is queued or running, and each label run spends one of 10 daily batches atomically when it starts. Toggling either switch bumps `memory_review_state.epoch`, and a read that returns under an older epoch, or with the switch off, is finished without saving. Suggestions are derived in code under an advisory lock by paging `chat_review_habits` past a cursor (`habits_through`, with an overlap, idempotent), so a crash after the label was committed derives from what was saved. Destination: the `@Spark` job's Spark, else `runs.acting_teammate_id` (new; recorded in `sparkSession` for a top-level turn with a Spark, which covers a camp conversation's leader), else the chat's linked Spark, else About me; a camp conversation turn with no recorded Spark is skipped, and turns from before this migration have none. Accept and Edit call `applyMemoryCommand` with no origin chat, so the receipt, Undo and limits are phase 1's. Suppression is a keyed HMAC of scope and normalised text in `memory_suppressions` (dismissed, edited, removed, undone, expired with a watermark), checked on every derive, so Forget, Undo and Dismiss survive a full rescan; an explicit save of the same line lifts it. Limits shipped, each from section 4 or 5: 20 waiting, 200 characters, 30 days, five evidence links, 20 proposals a day, one review row a day kept 30 days. Not shipped here and still phase 4's: time, token and cost caps (10 batches of 6 chats a day stand in for them), the suppression budget, weekly consolidation, and anything that saves on its own. Quotes are returned with the list, as in phase 2, because the user asked to see the cited message; they are read from `messages` at request time and never stored. While the switch is on the Insights About me kind is dropped and hidden, so one line is offered in one place. Fixes after review: accepting a suggestion decides it and saves its line in one transaction under the review lock (taken before the operation and Spark or About me locks, and never after them), and a repeat with the same operation id returns the first result; a habit that finds 20 suggestions waiting holds `habits_through` at its place so it is considered again when one is decided, while later habits are still cited; claiming a day and writing its `memory_reviews` row is one statement, and turning the switch off and on keeps the day and its spent batches (only the epoch and `habits_through` reset), reopening that day's row only while batches remain; **Offer them again** clears dismissals only, so an expired suggestion still needs new evidence; Undo of an About me line takes the `about-me` lock that saves take.

**Dependencies.** Integrate Home routing with the behavior from #609, camp leaders with #610 and the Spark page with #612. Verify #611’s save-race fixes when sharing Settings behavior. Check current branch status before depending on a PR. Keep the storage work independent of UI merge order.

**Documentation.** Update AGENTS.md, TEAMMATES.md, SPARK_HOME_PLAN.md, SPARK_SLEEP.md, the Spark and Memory guides, and What’s new. Run the repository checks, documentation validation and tool-size checks. Document what the user can undo, which records remain and what leaves the host.

## 7. Acceptance tests and release gates

| Area        | Evidence required                                                                                                                                                                                                                                                                    |
| ----------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Routing     | One request launches zero agent jobs and creates one row and one receipt. Retry after a lost acknowledgement, duplicate submission, queue replay, offline failure, undo twice, and identity reuse all behave deterministically.                                                      |
| Provenance  | Local typed and confirmed voice succeed. Paired chat, generated queue entries, assistant relays, imported content, quoted cues, tool calls and background jobs cannot auto-save. Confirm standalone commands never reach either legacy capture path.                                 |
| Isolation   | Teach Juniper a unique synthetic phrase. Inspect outgoing payloads for Juniper, Atlas, unaffiliated chat, builder, agent tools, reports and a camp switching leaders. Verify both presence and absence, including after compaction. Do not infer isolation from a model reply alone. |
| Lifecycle   | Add, edit, delete last line, rename, restart, delete and recreate Spark, delete source chat, simultaneous saves at the limit, navigation during writes, a stale editor and delayed Undo.                                                                                             |
| Safety      | No recognized secrets in provider payload, logs, rejected receipts or diagnostics. A line purporting to approve a push never bypasses a permission check. No screenshots of real preferences.                                                                                        |
| Providers   | Real Claude and Codex, fresh and resumed, busy and queued. Edited memory takes effect on the next turn. No repeated instruction note on later unchanged turns. Document any provider limitation before enabling that path.                                                           |
| Performance | Production build with 50 Sparks, 10 active jobs and waiting cards. Compare list requests and typing/switching against baseline. No new per-card requests or tasks over 50 ms. Record p95 turn preparation, prompt-size delta and reopen count.                                       |
| Usability   | Keyboard and screen reader feedback, narrow pane, reduced motion, no layout jump, visible destination, recoverable failure and no loss of newer draft text.                                                                                                                          |

### Long-term growth tests

- Simulate 365 daily reviews with a fixed set of Sparks and camps. Replay 10,000 variants of the same supported preference. Verify one entry, at most five evidence links, no redundant prompt changes and no growth in stored duplicates after reaching the limit.
- Flood multiple scopes with unique candidates and simultaneous writes. Assert every limit above after each transaction. Include a full protected list, an ignored cleanup review, expired retries, a full suppression budget and a later full-history rescan.
- Advance the test clock past 30 and 90 days. Check review expiry, inactivity pauses, user-confirmed retention, deliberate reactivation and permanent suppression after Forget. A missed week must catch up in bounded batches.
- Compare day 1 and day 365 on the same request and active preferences. Assert identical prompt text, bounded query counts and no session reopen from evidence refresh alone. Record storage by table and p95 retrieval time. Investigate any continued growth when scopes, live entries and user activity volume are fixed.

### Daily review tests

- Use more than 25 chats and include two workspaces, two camps, reused Spark names, mirrored Outpost threads, private and deleted sessions, archived opt-ins, missing recordings, and edits during a backfill. Verify coverage without duplication.
- Simulate a sleeping Mac, clock change, two workers, crash after commit, missed day, a disconnected provider and a spent daily budget. Verify bounded catch-up and no duplicate writes.
- Test a suggestion against later contradictory feedback, a one-time exception and an explicit correction. Removing evidence must suspend unsupported automatic entries. Forget and Undo must survive a full rescan.
- Verify local-only mode never sends history to a remote model. Confirm automatic learning cannot modify approvals, user rules, project files or explicit memories.
- Capture sanitized evidence for real Claude and Codex sessions using synthetic preferences. Include the destination, actual provider input, control run with memory off and subsequent task outcome. Do not publish personal history.

Measure accepted suggestions, undo rate, corrections repeated after a save, irrelevant notes injected, daily model spend, coverage and progress. Verify whether the next comparable task actually improves. A successful review may save nothing.

**Rollback.** Stop new review work, reject stale review commits and disable inferred delivery independently. Preserve explicit preferences. If the explicit feature is disabled, stop its writes and delivery without deleting data. Keep suppression records until the user resets them or deletes the owning scope.

## 8. Repository implementation map

Paths are relative to the repository root at the review baseline.

- `apps/server/src/workflow/chat-turn-steps.ts` calls keepAboutMe after a reply. `apps/server/src/companion/assistant-turn.ts` calls aboutMeForAskSpark at assistant turn start. `apps/server/src/about-me/capture.ts` excludes the assistant conversation from ordinary chat capture.
- `apps/server/src/about-me/lines.ts` slices a captured line to the limit. `apps/server/src/about-me/store.ts` keeps normalized forgotten keys and merges additions learned since a base document. Reuse validation and locking deliberately.
- `apps/server/src/remote/never-routes.ts` excludes About me reads as well as edits. `apps/server/src/orchestration/typed-on-mac.ts` checks remote_device_id and excludes voice. The existing chat source check alone cannot enforce the proposed local voice policy.
- `apps/server/src/workflow/turn-facts.ts` selects linked and child Spark briefs. `apps/server/src/agents/acp/spark-instructions.ts` frames teammate instructions as user instructions. `apps/server/src/agents/acp/turn-converse.ts` gates the changed-instructions note on Claude.
- `packages/contracts/src/spark-mention.ts` already supports multiple @mentions. The memory command needs stricter single-target behavior before ordinary mention dispatch.
- `docs/architecture/SPARK_SLEEP.md` describes the historical prototype, fact-checking and request-specific matching. Its results have not been rerun for this plan.
- `apps/server/src/recap/schedule.ts` and `apps/server/src/persistence/recap-facts.ts` provide scheduling patterns and demonstrate why the weekly input query is insufficient.
- `docs/guide/settings.md` describes terminal recording coverage. Determine actual availability on each installation.
