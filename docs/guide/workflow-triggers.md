---
title: Start a workflow on an event
nav: Start on an event
section: Sparks and workflows
type: how-to
order: 580
summary: Run a workflow in a chat when it starts, changes files, gets a commit, before publish or on a pull request update.
---

A triggered workflow runs in the chat that set it off, on its branch. About 2 minutes.

1. Open **Sparks**, **Workflows**, then **Edit** on a workflow.
2. Open **When it runs**. Turn on events under **More ways to start**.
3. Under **Where**, pick a **Camp**, or leave **Any camp**. The schedule shares it.
4. Set **Wait** so a burst starts one run.
5. Choose **Save**.

## The events

| Event                               | When it runs                                                 |
| ----------------------------------- | ------------------------------------------------------------ |
| **A chat starts**                   | After the first turn of a new chat succeeds.                 |
| **A turn changes files**            | After a Do turn keeps changes.                               |
| **Before publish**                  | At Full auto → PR, inside the turn, before Spark pushes.     |
| **A new commit on the branch**      | After a turn adds a commit. **Only on branches** filters.    |
| **A pull request opens or updates** | When a pull request Spark opened appears or gets a new head. |

Spark skips a run when nothing changed. **A chat starts** ignores chats Spark or a workflow started.

Under **More settings**, **Agents** lists each step with the agent, model and mode it runs on and where each comes from: **Step override**, **From workflow**, **Spark's own** or **From the chat**. **What runs may do**: **Tell the chat's agent only when there are findings** sends finding lines, and no update after a clean run.

## Hold the publish

With **Hold the publish while Critical or High findings are open**, steps mark findings by severity. A Critical or High finding, or an unfinished review, holds the publish.

- Fix it; the next turn reviews again.
- **Release hold** on the **Runs** tab; the next Full auto turn publishes.
- Ask for the publish, or **Stop <Spark>** to end the review.

## Let runs change files

With **Triggered and scheduled runs may change files**, Claude steps may leave uncommitted edits in the chat's worktree. Commits, pushes and installs stay refused.

> **Important:** A triggered run is not your message. It can't ask for a push, pull request or Spark action.

Paired devices need [**Change settings**](use-your-phone.md).

**Next:** [Run a workflow on a schedule](workflow-schedules.md)
