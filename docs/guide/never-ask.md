---
title: Never ask
section: Approve and review
type: how-to
order: 315
summary: Stop Spark's rules from asking.
---

Run agents with no card from your own Spark rules. About 1 minute.

> **Important:** With **Never ask** on, a web page, ticket or file the agent reads can make it delete files, change secrets or push, and nothing stops to ask you.

## Turn it on

1. On the Mac, open **Settings → Privacy & security → Spark rules**.
2. Turn on **Never ask**.
3. Read what stops asking, then select **Turn on Never ask**.
4. In each chat, [pick](agent-mode.md) **Bypass permissions** or **Full access**.

The mark **Never ask** then shows beside the mode in every chat. To stop, turn the switch off; your own rules are kept and apply again.

## What changes

| With Never ask on                                                        | What happens                                                                                           |
| ------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------ |
| Every [Spark rule](protected-paths.md#spark-rules), yours or the default | Follows the agent's mode: no card, no refusal.                                                         |
| **Bypass permissions**, **Full access**                                  | No card from your rules; the cards under What stays remain.                                            |
| Other modes                                                              | Ask only what the mode asks.                                                                           |
| The audit log                                                            | Says **Never ask is on** where it let through an ask or refusal, with what your rules would have done. |

It covers every chat, thread, Spark and workflow run on this computer, including turns started from a [paired device](use-your-phone.md).

## What stays

- Your company's rules: what they ask or refuse still does, in every mode.
- What is [always refused](protected-paths.md#what-is-always-refused).
- The agent's own questions and plan approvals, macOS prompts and sign-ins.
- Cards for Mac control, the Browser pane, the calendar and changing Spark's rules.

It can't be turned on from a paired device or on Hosted Spark. A rules file edited outside Spark to turn it on waits for **Review**, which shows the same confirmation.

**Next:** [Protected paths](protected-paths.md)
