---
title: Manage a long chat
section: Chats
type: how-to
order: 280
summary: Watch the context ring, choose when Spark compacts a long chat, and read the summary it leaves behind.
---

Keep a long chat inside the model's context. About 2 minutes.

Near full, Spark compacts the chat: the agent carries on from a summary; your transcript stays.

## Check how full the chat is

1. Past half full, **N% context** shows under the box: amber at 60%, red at 80% by default.
2. Select it for numbers and the **Prompt cache** timer.

![The context ring open, warning that the chat is getting full](images/compaction-ring-light.png)

Past red, Spark compacts before your next message, never mid-reply or with a card waiting.

Past amber, it also compacts after a finished plan or a newly opened pull request.

Work logs include [estimated cache expiry](expired-cache.md).

## Read the summary

Select **View summary** on the **Compacted** divider.

A handoff: goal, state, finished outputs, next steps, **Your decisions**, open questions and caveats, plus the branch and pull request.

**Exact identifiers** lists PR numbers, commits, files and links, never secrets.

## Change when Spark compacts

1. Open **Settings → Chats & autonomy** and find **Context compaction**.
2. Set **Warn at** (30% to 90%). This also sets the natural break threshold.
3. Set **Compact automatically at** (40% to 95%), or switch it off.
4. Switch off **Compact at a natural break** to skip that trigger.

## Compact idle chats

Claude can compact a chat idle for about an hour, so your next message isn't sent uncached. Off by default.

1. In **Context compaction**, switch on **Compact idle conversations**.
2. Chats use it from their next message; Claude [Terminal](terminals.md) sessions follow `idleCompaction`.

Summaries can drop detail; Spark doesn't count their cost.

## Answer the card

With auto-compaction off, **This chat is almost full** asks first, also at a natural break.

![The This chat is almost full card with its three choices](images/compaction-card-light.png)

| Choice                                | Result                                                    |
| ------------------------------------- | --------------------------------------------------------- |
| **Compact now**                       | Carries on in this chat from a summary.                   |
| **Start a fresh chat with a summary** | A linked new chat, "… (continued)", gets your message.    |
| **Keep going**                        | Sends as is; the card returns 10 points later, up to 95%. |

**Next:** [Open a terminal](terminals.md)
