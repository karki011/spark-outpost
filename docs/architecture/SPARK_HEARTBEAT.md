# Spark heartbeat

> **Status: built (December 11, 2026)** as the two gaps below and **Check on a schedule…** on a Spark's Setup tab. There is no separate heartbeat feature. Differences from the text below: the earlier-runs block is added only while quiet is on (without it, steps don't use the findings format); a clean tick's line says how many checks found nothing today, and two or more clean ticks of one workflow in a row fold into one row in the chat ("<Workflow> checked N times, found nothing · last at <time>", opened to show each tick). The chat's runs carry `quietTick` (workflow id and name) for a succeeded lane run with no report whose workflow has quiet on now, the same test attention uses; a tick with findings, a failed or running tick and any other turn break the fold.

## The problem

A Spark runs only when something hands it work: a workflow step, an `@Name` job, a trigger or a schedule. Some duties are standing ones, such as "tell me when a ticket of mine has sat in Review for two days". Most checks find nothing.

Shogo AI calls this a heartbeat. `AgentGateway.heartbeatTick()` reads the workspace's `HEARTBEAT.md` and skips the model when it is missing or empty. Otherwise it sends a `[HEARTBEAT]` prompt; the model answers exactly `HEARTBEAT_OK` when all is fine, and any other answer is delivered as an alert. Results go to `HEARTBEAT_LOG.md` (capped at 20), whose tail returns in the next prompt with "Do not repeat work they already finished". Ticks are scheduled every 1,800 seconds by default (60 minimum), with jitter, quiet hours and a circuit breaker, in a fresh session on a pinned model. The fresh session came after one shared heartbeat session grew for ten days and billed about $467 in a day.

A heartbeat adds three things to "run this on a schedule": a **standing duty** (what to watch, not a task to finish), a **quiet exit** when there is nothing to do, and **memory of earlier ticks**.

## What Spark already has

A workflow with one step naming the Spark, a schedule, and **Tell the chat's agent only when there are findings** (`workflow_triggers.quiet_when_clean`) on is most of a heartbeat:

| Need                  | Already there                                                                                                                                                                                                               |
| --------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Standing duty         | The step's prompt or the schedule's message, beside the Spark's `SPARK.md` and skills in its brief.                                                                                                                         |
| Interval, quiet hours | `workflow_schedules`: every N minutes to weeks, a from/to window, weekdays. The window does not wrap midnight, so "quiet 22:00 to 07:00" is the active window 07:00 to 22:00.                                               |
| Where it runs         | The workflow lane (`runs.route.workflowLane`) in the schedule's own chat, beside the chat's turns, never on the chat's agent session. Each step is a child run with a fresh session, which Shogo had to retrofit.           |
| Nothing to do         | Steps use the findings format; `backgroundReport` returns nothing for a succeeded run with no finding lines. Code parses findings, not a magic string.                                                                      |
| Results               | Findings reach the chat as a queued **Workflow report** turn (run source `workflow`), acted on under the chat's mode, never published.                                                                                      |
| Duplicates, restart   | Compare-and-swap on `last_checked_at`, a unique slot index, the slot's `message_id` as the run's idempotency key; a stranded claim is retried under the same id; the report is stored and queued in one transaction.        |
| Overlap               | A slot is skipped as `previous_running` while the previous run is going.                                                                                                                                                    |
| Spark pause           | Due slots become one Held line. Use **skip** for missed slots: a missed check is not owed.                                                                                                                                  |
| Authority, safety     | Never the user's message: no push, pull request or Spark action on its basis. The step runs in `ask` under the Spark's mode; the safety floor, Spark rules, untrusted-data marking and the send flag apply as for any step. |
| Cost                  | Each run's tokens and cost, "N runs today" on Home, and the schedule tab's estimate (last run's cost times `runsPerDay`).                                                                                                   |

## The gaps

**1. A clean tick is not silent.** In `persistence/attention-items.ts`, `latest` takes a chat's newest top-level run whatever its route, so a clean lane run still makes a `run-done` update. With **Notify when a turn finishes or fails** on, a paired device also gets a push, and the chat gets a `laneLine` "finished with no findings" divider. At 30-minute ticks that is 48 updates a day for nothing.

Change: leave a succeeded lane run that sent no report (`workflow_runs.report_message_id` null) out of `run-done` and the finished-turn push, and fold its chat lines into one ("Checked 12 times today, nothing found"). A failed tick still yields `run-failed`. A clean tick never chimes, counts or pushes. This filters derived state; it adds no attention kind.

**2. Ticks don't remember each other.** A step sees only earlier steps of its own run, and the chat's agent sees only non-clean reports. Change: a `previousTicks` block in the step prompt of a scheduled lane run (source `schedule` or `catch_up`) with the last five runs of that workflow in that chat, oldest first: a clean run as one line with its time, a run with findings as its finding lines. It is marked like `earlierBlock`, as other agents' output that is information, not instructions.

Five limits prompt size, not runs, cost or time; it is not a budget. It is a risk: a past finding may quote a ticket or page, giving untrusted text a lasting place in later prompts. Pass finding lines only, never full replies, keep the block marked untrusted, and count it as a work-data read for the send flag.

## Deliberately not added

- **No `HEARTBEAT.md` in the Spark folder.** It would bring a new file kind, a second schedule table and scheduler, and new tool rules, duplicating `workflow_schedules`. If the one-step workflow proves fiddly, phase 2 adds **Check on a schedule…** on a Spark's page, which creates that workflow with quiet on and missed slots skipped. Only if people ask.
- **No caps, budgets or timers.** The interval is a schedule the user picks, not a spending limit. No minimum beyond the schedule's one minute, no daily tick cap, no circuit breaker that stops ticks. Cost is shown on the run, the schedule tab and the Spark's usage, never capped.
- **No forced cheap model.** The Spark's own model wins, as for every step. Cheap ticks mean a Spark set to a light model.

## Do not copy from Shogo

- The paywall (`assertPaidWorkspace`).
- Falling back to the platform's economy model: Spark never picks a model the user didn't.
- "Take action as needed" with every tool: a Spark step reads and reports; edits need **Triggered and scheduled runs may change files**, and pushes, pull requests and installs stay refused.
- Alerts sent straight to channels and appended to daily memory: delivery is the chat and attention state, and a tick never writes About me or project memory (`SPARK_SLEEP.md`).
- String matching on `HEARTBEAT_OK`.

## Should it be built?

Build only the two gaps, and only once a user has a standing duty that an event trigger can't serve. Polling a model every 30 minutes to hear "nothing" costs money and background load; commit, pull request and chat-start triggers cost nothing until something happens, so prefer them where they exist. The quiet-tick filter is worth doing anyway, since it removes Updates noise from every quiet scheduled workflow today. Don't build a feature named "heartbeat"; document the pattern in the Sparks guide as "a Spark that checks on a schedule".

## Open questions

- Should a clean run still count in Home's "N runs today", as the one sign that ticks are running?
- Is five earlier ticks right, and should findings the chat's agent already acted on still be passed back?
- Should the shortcut suggest an interval? Leaving it empty makes the user choose.
- The scheduler runs only while Spark is open, so a sleeping Mac misses slots. Should the schedule tab say so for a standing duty?
