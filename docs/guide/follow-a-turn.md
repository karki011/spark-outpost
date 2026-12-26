---
title: Follow, stop and queue messages
nav: Follow, stop and queue
section: Chats
type: how-to
order: 260
summary: Follow work, stop it, queue files and messages, or delete a chat that is running.
---

About 2 minutes.

## See what's happening

1. Watch for **Starting**, **Waiting for Claude**, **Writing**, **No output for 2m**, [**Repeating**](trouble-runs.md#a-run-seems-stuck).
2. Waiting cards appear last.
3. Summaries: commands **passed** or **blocked**, tools **done**.
4. Browser, web and Mac steps show.
5. Code Mode labels discovery and combining; failures expand.
6. Edits show **+N −M**; open as diffs.
7. Done to-dos fold.
8. Sidebar blobs show **Agent TV**.
9. **Agents working** → task → **Send**. Agents report back. **Esc** returns.
10. Message threads under **Started**.

**Open in terminal** shows failures in a [dock tab](terminals.md#watch-an-agents-command).

**Chat actions → Ask aside** asks separately about recent messages. **Add to draft** quotes the answer.

## Stop a turn

**Esc** closes the open scroll band first, then stops the turn.

## Background work

[Watch background work](background-tasks.md) lists what Claude left running. **Stop waiting** ends Claude’s **Sleeping until 10:48**.

Agent waits stop at 30 minutes (**Continued on its own**).

## Queue messages

Queues survive restarts; drafts stay in this browser.

1. **Enter** queues while the main agent works.
2. **⌘Enter** sends now, before the queue: **Sending**, **Sent**, then **Claude took this in**.
3. Waiting on sub-agents or tasks, **Enter** sends now; a running Spark reads it.
4. Queued: **Edit**, **Move up**, **Move down**, **Remove**, **Send now**; **Retry** is read-only.

| When                      | Spark                                 |
| ------------------------- | ------------------------------------- |
| The turn finishes         | Sends in order.                       |
| Stopped or failed         | Paused until **Send now**.            |
| You stop before it's read | **Send as next message** or **Edit**. |
| Agent can't take it       | Queued first.                         |

## Delete a running chat

**… → Delete → Confirm delete**. **Undo** restores.

## After a turn

Steps fold under **Worked for …**, except steered replies; selections stay.

| Under a reply                    | Use it to                                       |
| -------------------------------- | ----------------------------------------------- |
| **Good result** / **Bad result** | Rate the PR turn.                               |
| Selected text                    | **Add to chat**, **Comment**, **Copy**.         |
| Choices                          | Only fill the message box, or **Show as list**. |
| HTML folds                       | **Enter** toggles.                              |
| `/fresh` or **… → Start fresh**  | Drop old context.                               |
| Ticks left of the thread         | Jump to messages.                               |

**Next:** [Answer an approval card](answer-approvals.md)
