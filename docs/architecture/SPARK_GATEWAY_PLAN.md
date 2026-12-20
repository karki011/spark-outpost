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

Write a result to the owning chat as a system update with a run link. Use that same record for Lookout when requested. A result must never impersonate the user or trigger publishing. Keep quiet recurring checks in the log, surface failures and suppress duplicate notifications. Test restarts around the due time, daylight saving changes, paused Spark, deleted chats, revoked access, changed PR heads and a second click on Save.

### 3. Coordinate active work

- Give each assignment an owner, goal, allowed tools, revision, expected evidence and terminal outcome. Pass relevant instructions and bounded context. Keep unrelated conversations private. Choose models using existing delegation tiers. Default to a single level of workers for external jobs.
- Expose capabilities per provider. If a child cannot receive a message directly, name the lead as recipient. Distinguish queued, delivered, interrupted and failed. Preserve an unsent draft on failure. Never label an acknowledged queue insertion as completed work.
- Keep one actionable question per pending card ID. Resolve through the owning chat and invalidate all projections. An answer copied from another chat can supply context only. Use a fresh authorization bound to actor, target and exact action for privileged operations.
- Group routine completions into one lead summary. Surface blockers immediately. Keep per-attempt evidence, command results and costs in the existing session and workflow logs. Reconcile unknown external effects before retrying. Do not replay writes after a crash.
- Test 1, 5 and 32 workers, simultaneous chats, out-of-order completion, steer versus queue, cancellation during a tool call and reconnect after the parent exits. Compare first acknowledgement, input latency, duplicate turns, cost and idle CPU against the same tasks on main.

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
