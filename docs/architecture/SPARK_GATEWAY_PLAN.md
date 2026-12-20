# Spark Gateway and background work

Design proposal based on Spark main at 3ead77ee and a local [Hermes v1.0.7](https://github.com/NousResearch/hermes-agent/tree/v1.0.7) trial. This branch includes the live activity view and scheduled PR checks. Each later phase has a separate release decision.

## The experience

From a camp chat, ask “Review #513 and tell me when checks finish.” Keep typing while the lead works. Open **Background work** to see workers. Answer a question once from the owning chat. Leave for GitHub or close the window. When something changes, open **New results** in Lookout to get back to the evidence. A paired phone shows the same outcome. A future external channel can start the same restricted review and receive a reply.

The lead chooses the smallest useful assignment. A quick lookup uses a tool. Independent checks use provider workers. A job needing a separate branch, pull request, or its own conversation gets a [thread](THREADS.md). Repeated procedures use a saved Spark or workflow. Keep Claude and Codex in charge of their own [ACP loops](ACP_AGENTS.md). Spark owns routing, identity, persistence, permissions, cancellation and evidence.

In the local trial, Hermes returned a worker result automatically and kept it through a reload. A follow-up interrupted an in-flight model request. Qwen miscalculated a sum until a terminal check corrected it. These observations motivate separate delivery states and independent verification. They establish no latency or accuracy advantage over Spark.

## Delivery sequence

### 1. Keep active work and results within reach

- Show up to three familiar blobs above the composer, preview five working agents and open the existing agent list for the rest. Preserve the inline fallback when a pane has no agent inspector. Completed turns keep their history. Shell tasks retain their own stop controls.
- In Lookout list view, group fresh finished, failed and clean PR events by visible chat. Show three by default. Reuse the server attention feed and its read marks. Results never increment Needs you. No new polling, sidebar destinations or background map work.
- Exercise keyboard opening and dismissal, split chats, phone widths, large crews, missing data, a completed turn, light and dark themes and opening the owning chat. Verify both providers with live runs before claiming parity.

### 2. Schedule a follow-up from a chat

Start with one read-only check on one explicitly selected PR. In Session → Follow-up show the repository, PR, current revision, timing, destination and one sentence describing what Spark will check. Hide unavailable choices. On mobile use the same form with a sheet. Expose edit, pause and remove, plus last outcome and next run.

| Choice             | Execution and recovery                                                                                                                                                                     |
| ------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| In 30 minutes      | Save an absolute due time. A one-time check survives a restart. On wake, run once if still relevant and show that it was late.                                                             |
| When checks finish | Reuse the existing PR watch. Bind to repository, PR and head SHA. Pending or missing data never means passed. On a new head show the change and require a new choice for the old revision. |
| Weekdays at 9      | Reuse the [scheduled check](SPARK_HEARTBEAT.md), timezone, missed-slot policy, overlap guard and existing workflow run log. Show the next three local times before saving.                 |

The current workflow schedule belongs to a workflow. A one-time chat follow-up needs a durable association with the originating chat and a separate trigger identity. Define that contract before adding the clock action. Reuse the workflow scheduler and PR watcher. Do not change global automatic PR follow-up preferences. Start with structured check data. Arbitrary instructions require a separate read-only execution policy.

Write a result to the owning chat as a system update with a run link. Use that same record for Lookout when requested. A result must never impersonate the user or trigger publishing. Keep the last 30 results per watch including quiet checks. Show the latest five, surface failures and suppress duplicate notifications. After five minutes for checks to appear, a successful empty CI read completes “When checks finish” with “No checks reported”. An unavailable read retries. Test restarts around the due time, daylight saving changes, paused Spark, deleted chats, revoked access, changed PR heads and a second click on Save.

**Upgrade order.** Stop all previous Spark servers and approval workers sharing the database before migrating. Start only workers that handle `pr_check` before accepting scheduling requests. Never run mixed versions against this queue. Before rollback, stop producers and drain all waiting and running PR checks with the current worker. Resolve pending schedule cards before starting an older server. Older attention clients omit PR results until they opt in with `prChecks=1`.

### 3. Coordinate active work

**User goal.** While five workers review a PR, the user can tell the lead to skip a file, answer one blocking question from a phone, and return to one report with links to the evidence. Keep the main composer usable throughout. Reuse Background work, Agent TV, the existing inbox, thread cards and Lookout. No new destination or external intake in this phase.

#### 3a. Tell the right agent

Start with the lead composer and the worker detail view. Show **Message agent** only when the provider can route directly to that worker. Otherwise offer **Ask lead to redirect**, naming both the lead and intended worker before submission. Never silently reroute a message after the worker finishes. Offer to copy the unsent text to the lead.

- Bind each assignment to its workspace, chat, owning run, worker and attempt. Record the goal, revision, permitted tools, expected evidence and outcome. Send only relevant context and instructions. Reuse delegation tiers and cap future external jobs at one level of workers.
- Use the [existing ACP delivery signals](ACP_AGENTS.md). **Steer** requests a change during the current turn. **Queue** waits for the next eligible turn. Show queued until the recipient acknowledges insertion. Acknowledgement does not establish execution. Keep interrupted, failed and uncertain deliveries distinct.
- Persist a message ID before dispatch. Deduplicate on reconnect and restore drafts on confirmed failure. If dispatch is uncertain, reconcile with provider history before offering retry. Never replay writes automatically.

**Acceptance.** Exercise both actions against real Claude and Codex, including the supported fallback protocol. End a worker during send, disconnect after dispatch, restart the parent and switch between simultaneous chats. Each message reaches at most one intended recipient. No duplicate turn, lost draft, cross-chat delivery or unexpected interruption.

#### 3b. Answer once

Use the owning chat's pending card ID across the thread, side panel, Lookout and phone. Submit to the owner with the expected card version. Update all views after commit. Keep a compact read-only receipt in history. If two devices answer together, the first valid answer wins and the other device shows that receipt.

A copied answer is context only. For a privileged action, show the actor, exact action, target and revision and require fresh authorization. Reject expired, revoked, superseded or already consumed approvals. Never treat a general “yes” as consent across chats.

**Acceptance.** Race desktop and phone answers, reopen a stale tab, cancel before responding and change the target revision. Verify one accepted answer, no stale Needs you badge after sync and no action on invalid approval.

#### 3c. Report the outcome

Surface blockers immediately. As workers finish, remove their blobs and retain individual attempts in the inspector. The lead posts one summary per assignment group with completed, failed, cancelled and still-unverified work. Link each claim to the responsible attempt, command result, revision and recorded cost where available. Use the same result ID in Lookout. A failed notification must leave the report readable in chat.

**Acceptance.** Replay out-of-order and duplicate completions, cancel during a tool call and reconnect after the lead exits. Compare 1, 5 and 32 workers against main on the same machine and tasks. Record p50 and p95 acknowledgement and composer input latency, idle CPU, duplicate turns and cost. Separate simulated load from live provider runs. Require zero duplicate reports, no lost blockers, no work polling after completion and no regression in typing or scrolling before expanding rollout.

Ship 3a, 3b and 3c as separate PRs in that order. Gate the gateway pilot on the delivery and authorization tests. Keep the existing chat path available if a provider lacks a capability.

### 4. Prove a gateway round trip

Begin with the existing [hosted Agent Access](AGENT_ACCESS.md) REST and MCP surface. Preserve [paired desktop access](REMOTE_CONTROL.md). Keep agent tokens off the Mac control routes. Pilot one external client, one repository and one read-only PR review. Verify tool permissions and checkout isolation before turning it on.

1. Authenticate and authorize the caller. Bind workspace, connector account, sender, conversation and external thread to the permitted Spark chat. Unknown routes fail closed. Sharing a channel does not grant shared memory or repository rights.
2. Deduplicate by authenticated source and event ID. Persist the request and reply destination before returning a run ID. A follow-up resolves through the same binding. A different sender cannot reuse a guessed conversation ID.
3. Route through the existing lead and report progress in Spark. Enforce limits on active jobs, work per job and spend at admission and during execution. Show queue position or a clear limit error. Keep local chat usable during a burst.
4. Persist the outcome separately from delivery. Retry transport failures with bounded backoff and a stable delivery ID. A timeout after dispatch becomes uncertain until reconciled. A failed delivery leaves the completed run visible in Spark.
5. Verify duplicate input, wrong tenant, expired token, lost reply, restart between completion and delivery, offline approval channel and cancellation. Require one execution per accepted event and zero cross-account disclosures.

### 5. Add channels and reusable procedures

Add one opt-in messaging connector after the hosted pilot passes. Use Settings → Connections for identity, permitted camps, allowed senders, outbound destinations, test and revoke. Default to private replies with a link to Spark. Require explicit configuration for shared channels. Record delivery outcomes without secrets. No automatic forwarding of transcripts or attachments.

Use Sparks for named specialists, Workflows for schedules and Lookout for results. Offer to save an effective procedure with evidence and a preview of the permissions it needs. Apply the existing [memory policy](SPARK_MEMORY_PLAN.md) for review, scoping, deletion and retention. Never convert external content into durable rules or authority.

## Release gates

Each phase can ship independently. For UI changes capture seeded desktop and mobile evidence. For persistence changes add database tests for idempotency, restart and cancellation. For provider changes run real Claude and Codex sessions, including queue and steering, with the existing protocol fallback. Roll out external access disabled by default. Turning off a connector stops intake and outbound retries without losing the audit trail. Keep the app functional if a connector or provider is offline.
