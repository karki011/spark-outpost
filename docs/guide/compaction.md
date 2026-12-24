---
title: Manage a long chat
section: Chats
type: how-to
order: 280
summary: Watch the context ring, choose when Spark compacts a long chat, and read the summary it leaves behind.
---

Keep your transcript when compacting. About 2 minutes.

## Check how full the chat is

1. **N% context** appears past halfway, amber at 60%, red at 80%.
2. Select it for the **Prompt cache** timer.

![The context ring open, warning that the chat is getting full](images/compaction-ring-light.png)

Spark compacts before your next message at red, or at amber after a finished plan or newly opened pull request.

Work logs include [estimated cache expiry](expired-cache.md).

## Read the summary

Select **View summary** on the **Compacted** divider.

Check progress, **Your decisions**, open questions, branch and PR.

**Exact identifiers** lists PR numbers, commits, files and links, never secrets.

## Change when Spark compacts

1. Open **Settings → Chats & autonomy** and find **Context compaction**.
2. Set **Warn at** (30–90%), also the natural break threshold.
3. Set **Compact automatically at** (40–95%) or disable it.
4. Optionally disable **Compact at a natural break**.

## Compact idle chats

Claude summarizes a chat of 100K tokens or more 50 minutes after its last reply, before its cache expires. Your messages go first.

To stop it, switch off **Compact idle conversations** in **Context compaction**. Claude [Terminal](terminals.md) sessions follow `idleCompaction`.

Summaries use Claude, uncounted by Spark, and can drop detail.

## Start a fresh chat

At $100 of known chat costs, Spark offers **Start a new chat with a handoff** after a PR merges or a plan finishes. Your linked chat opens with the summary and waits for your message.

**Keep going** hides the offer until the cost doubles. Change or disable **Suggest a fresh chat at** under **Context compaction**.

## Answer the card

With auto-compaction off, **This chat is almost full** asks first.

![The This chat is almost full card with its three choices](images/compaction-card-light.png)

| Choice                                | Result                                                    |
| ------------------------------------- | --------------------------------------------------------- |
| **Compact now**                       | Carries on in this chat from a summary.                   |
| **Start a fresh chat with a summary** | A linked new chat, "… (continued)", gets your message.    |
| **Keep going**                        | Sends as is; the card returns 10 points later, up to 95%. |

**Next:** [Open a terminal](terminals.md)
