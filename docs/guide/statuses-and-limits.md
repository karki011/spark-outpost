---
title: Statuses and limits
section: Reference
type: reference
order: 1290
summary: What each status label means across providers, chats, Sparks, tickets, the Map and Spark Island, and the fixed limits.
---

## Provider tiles

| Status                                                 | Means                        |
| ------------------------------------------------------ | ---------------------------- |
| **Not set up**                                         | Nothing connected.           |
| **CLI not installed**                                  | Install `claude` or `codex`. |
| **Needs sign-in**                                      | Sign in, or pass a **Test**. |
| **Connected · Local CLI** / **API key** / **Endpoint** | Ready.                       |
| **Error**                                              | **Test** says what's wrong.  |

## Chat list

A mark before each title shows the chat's state. Point at it for its step, **Waiting 3m**, **Finished 2:41 PM** or why it stopped.

| Mark                | Means                                                         |
| ------------------- | ------------------------------------------------------------- |
| **!**               | Needs you: a card, question or Terminal session waits.        |
| Filled dot, pulsing | Working: a turn, background agents or a Terminal session run. |
| Ringed dot          | Ready for review: a turn finished; not opened yet.            |
| Two bars            | Held: a sub-chat that hasn't started.                         |
| Check               | Done: a finished sub-chat.                                    |
| Cross               | A turn failed or was interrupted.                             |
| Flag                | Flagged by Spark, or a shell tab alert.                       |
| Empty ring          | Quiet.                                                        |
| Icon after title    | Pull request open, draft, merged or closed.                   |

A chat that needs you has a tinted row.

A project's card counts what its chats are doing (**1 needs you · 2 working**); folded, it lists those needing you or working.

**History** holds archived chats; **Unarchive** brings one back.

**Archive inactive chats** ([Settings](settings.md), 2 days by default) archives a chat idle that long. Pinned, working and waiting chats, running Terminal sessions and parents with a **Working** or **Held** sub-chat stay.

**Projects** lists projects with an active chat; others are under **Choose project**.

**Flagged by Spark**: an unreviewed action crossed a protected path; it never counts.

## Spark cards

| Status                | Means                                                              |
| --------------------- | ------------------------------------------------------------------ |
| **Working**           | A request in one of its chats runs.                                |
| **Needs you**         | A card in one of its chats waits.                                  |
| **Done** / **Failed** | Latest request finished in the last hour / failed in the last day. |

Sub-chats: [five statuses](sub-chats.md#statuses).

## Ticket groups

| Group                      | Holds                                         |
| -------------------------- | --------------------------------------------- |
| **Needs you**              | A linked chat waits, or a rule flagged it.    |
| **In progress with Spark** | A linked chat runs.                           |
| **Started**                | In progress in your tracker, no chat running. |
| **Up next**                | Assigned to you, not started.                 |
| **In review / PR open**    | Either, with a checks badge.                  |
| **Done recently**          | Done or PR merged in the last 7 days.         |
| **Created by me**          | Open tickets you reported, any assignee.      |

## Map status

| Status             | Means                      |
| ------------------ | -------------------------- |
| **Updated** _time_ | Up to date.                |
| **Waiting**        | Build not started.         |
| **Paused**         | Agents run; resumes after. |
| **Map failed**     | Point at it for why.       |

## Spark Island states

| You see                          | Means                                           |
| -------------------------------- | ----------------------------------------------- |
| Scout's eyes scan                | **Working…**                                    |
| Amber count beside Scout         | **Needs you**                                   |
| Dashed count on Scout            | Set aside                                       |
| Happy face                       | **Done**                                        |
| Worried face                     | **Failed**                                      |
| Scout alone                      | **Quiet**                                       |
| **Terminal session** on the card | Answer in **Open terminal**; no commands shown. |

With **Reduce motion** on, only faces change.

## Prompt cache

Idle Claude chats badge the context ring; Terminal sessions say **Cache warm · …**. Never during a turn, sub-agent or card.

| Shows                                                                                 | Means                                   |
| ------------------------------------------------------------------------------------- | --------------------------------------- |
| Green badge, **Prompt cache warm · 42 min left**                                      | Time left in the last write's lifetime. |
| Blue badge, **Prompt cache expires in 1 min**                                         | Last minute of 5, or last 5 of 60.      |
| Slashed badge, **Prompt cache expired, next message re-writes ~182K tokens (~$3.64)** | About tokens × cache-write price.       |
| Clock badge, **Prompt cache last used 12 min ago**                                    | Lifetime unknown.                       |
| **This turn re-wrote …**                                                              | At least half the last context.         |
| **Cache hit** in **Cost**                                                             | Cache reads ÷ all input tokens.         |
| **Next message re-sends ~182K tokens uncached**                                       | Another model picked.                   |

## Limits

A ring above **Pause** shows Claude plan use and resets past 70%; Terminal **Cost** shows **Usage limits**.

| Limit                                | Value                                    |
| ------------------------------------ | ---------------------------------------- |
| Approval card expiry                 | 30 minutes                               |
| Open terminals, all chats            | 12, 5,000 lines each                     |
| A Spark's standing instructions      | 2,000 characters                         |
| Diff shown before **Load full file** | 2,000 lines; files over 1 MB stay folded |
| Hold-to-confirm                      | 1.5 seconds; undo window 10 seconds      |
| App logs kept                        | About 8 MB                               |
| Ticket reads reused                  | 20 seconds; **Refresh** skips it         |
