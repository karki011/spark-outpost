---
title: Choose models for delegated work
nav: Models for delegated work
section: Connections
type: how-to
order: 865
summary: Pick the Light, Medium and Heavy models a chat's agent gives its sub-agents, and see how the agent decides between them.
---

Choose models for your workers. About 1 minute.

## Automatic routing

For tiered threads without a named worker, Spark weighs available Claude and Codex models, reported limits and independent review. Tied tasks can split across providers. Missing usage is unknown.

Hover a worker for the reason. **Analytics → Insights** shows outcomes, time and cost. Each signal needs ten matching samples in 30 days to influence routing.

## Work across providers

In a camp, try “Give the API tests to Codex and the settings page to Claude in separate threads.” The lead can also pick connected providers. Each thread reports back.

Connected providers follow the chat’s permission mode. Auto starts threads without a separate provider prompt. An ask-first mode can still require approval.

In **Settings → Chats → Agent sessions**, turn off **Agent delegation** to work alone next turn. Existing workers continue.

## Continue at a usage limit

With reported usage, Spark saves a checkpoint at 90% or an estimated 20 minutes left.

When Claude or Codex runs out, choose **Continue with** the other connected account. **Switch and remember** applies only to this chat and direction. You can wait for a known reset instead.

## Pick the three models

1. Open **Settings → AI providers → Models**.
2. Under **Delegated work**, choose each tier or **Chat's model**.
3. Use **Reset to suggested** to restore defaults.

| Slot       | Used for                                      |
| ---------- | --------------------------------------------- |
| **Light**  | Searching, listing and running checks         |
| **Medium** | Routine edits with the decisions already made |
| **Heavy**  | Hard problems and the final review            |

Changes apply next message. Spark uses the destination provider's tier when available. An explicit model wins. Native sub-agents follow provider rules. A blocked worker can retry with a stronger model.

**Next:** [Manage providers, models and Jev](providers-and-models.md)
