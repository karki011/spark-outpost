---
title: Run a workflow on a schedule
nav: Run on a schedule
section: Sparks and workflows
type: how-to
order: 570
summary: Have a workflow start by itself every N minutes, hours, days or weeks, and see what ran, what was skipped and what was held.
---

A scheduled workflow starts by itself while Spark is open on your Mac. About 2 minutes.

1. Open **Sparks**, then **Workflows**, and choose **Edit** on a workflow.
2. Open **When it runs**. Turn on **On a schedule**, under **More ways to start** if folded.
3. Set **Every** and its unit. To run on some days only, pick them under **Only on**.
4. For minutes and hours, set the hours it runs **between**. For days and weeks, set the time.
5. Write **What to tell the workflow**. Under **Where**, pick a **Camp**.
6. Choose **Save**.

**Next runs** lists the next three times and an estimate of runs and cost a day. The estimate is not a limit.

## What happens when

| When                              | What Spark does                                                                 |
| --------------------------------- | ------------------------------------------------------------------------------- |
| The Mac slept or Spark was closed | **Run once when back** starts one run, however many were missed. **Skip** none. |
| The schedule's last run is going  | Skips the time and says so on the **Runs** tab. Runs in other chats don't.      |
| [Spark is paused](pause-spark.md) | Holds the time. On resume it starts one run, or none with **Skip**.             |
| The workflow or camp is gone      | Doesn't start, and the **Runs** tab says why.                                   |
| You delete the workflow           | Its schedule is deleted with it.                                                |

## Where runs go

Every run is a turn in one chat named after the workflow, in the camp you picked. With **Any camp**, that chat has no camp. It's under **Runs**, not Chats.

While the schedule is on, Spark doesn't archive that chat.

A finished run is an update, unless quiet is on and it found nothing. Home shows one line per schedule, such as "Pre-PR review: 12 runs today, 1 failed".

> **Important:** A scheduled run isn't your message and never waits on a card: no push, pull request or Spark action that would ask.

Paired devices need [**Change settings**](use-your-phone.md).

**Next:** [Pause automatic work](pause-spark.md)
