---
title: Analytics insights
nav: Insights
section: Reference
type: reference
order: 1265
summary: Compare memory use and read the five activity checks in Analytics → Insights.
---

**Analytics → Insights** reads what Spark recorded on this computer and lists five rows for the range you picked. For the rows, nothing is sent anywhere and no model is called. No row changes a setting.

Below the rows, [Suggestions from your chats](chat-suggestions.md) is a separate part that uses a model and is off until you turn it on.

## Time to first activity

Compare the median wait by provider and the ACP version each connection actually used. The timer starts when Spark begins work on a chat turn and stops at the first thought, tool call or reply text.

Older turns without timings are excluded. The table appears after the first measured turn in the selected range. Differences in tasks, models and connection reuse can affect timing.

## Memory impact

On this computer, filter by Spark, Camp or provider. **After** covers selected days starting no earlier than the first recorded day with memory. **Before** covers equally many days immediately before that first day. Each metric needs 20 samples per period.

The comparison includes finished chat turns with and without memory. Older turns may lack records. A Camp filter needs a recorded single Camp. Changes in tasks or models can affect results.

Expand recent use to open chats. Counts describe active instructions, including reused ones. They cannot tell you whether the model followed them.

## What a row shows

| Part                       | Meaning                                                                            |
| -------------------------- | ---------------------------------------------------------------------------------- |
| **Worth a look**           | The pattern showed up in this range                                                |
| **Looks fine**             | Spark checked and found nothing                                                    |
| **Not enough data yet**    | The row needs more history; it says how much                                       |
| **Measured**               | The amount is what those turns cost                                                |
| **Estimated**              | The amount is worked out from model card prices or a comparison, and is not a bill |
| **Where it showed most**   | Up to three chats; select one to open it                                           |
| **How this is worked out** | The rule behind the row                                                            |

Rows that are worth a look come first, largest amount first.

## The rows

| Row                       | Counts                                                                                                                                       | Needs                                           |
| ------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------- |
| **Prompt cache rebuilds** | Turns whose first request wrote half or more of the chat's context to the [prompt cache](statuses-and-limits.md#prompt-cache) again, and why | 20 turns that follow a turn with a cache record |
| **Heavy context**         | Turns that ended with the context over 60% full, and what they cost                                                                          | 20 turns that reported their context            |
| **Effort level**          | One model's two highest effort levels you used: cost a turn, and how often a turn was rated bad, reverted or corrected                       | 20 turns at each level                          |
| **Stuck loops**           | Three or more turns in a row in one chat that failed, were corrected, asked again or reverted                                                | 20 turns                                        |
| **Approval cards**        | Cards you answered yourself, how many you allowed and how long they waited                                                                   | 20 cards                                        |

## Merged pull requests

This card in **Analytics → Spend** covers pull requests your chats opened, by merge date.

- **Cost per merged PR**: the chat's agent spend since its last merge, shared by pull requests open together.
- **Request to merge** (from your first message, if you sent one) and **Open to merge**: median times.

A thread's cost leaves out the chat that started it.

## Limits

- **Effort level** compares your own past turns. Harder tasks may have gone to the higher effort, so it is a hint.
- **Prompt cache rebuilds** is exact for Claude and Z.ai. For Codex or a custom endpoint it is worked out from turn totals after a long pause, so it finds fewer.
- **Stuck loops** leaves out failures from a rate limit, a usage limit, a sign-in or an overloaded provider.
- **Approval cards** never suggests a looser [agent mode](agent-mode.md) or rule.
- On a subscription, amounts are what the same use would cost at list prices.
