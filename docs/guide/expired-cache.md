---
title: Come back to an idle chat
nav: Idle chats
section: Chats
type: how-to
order: 282
summary: What Spark does when you return to a large Claude chat after a pause, and how to change it.
---

Check the estimated cost of resuming a long chat. About 1 minute.

Claude can report 5-minute and 1-hour writes in one request. Spark estimates when the longer part may expire. Shorter parts can expire sooner. Only a later request can show how much was reused.

1. Select **N% context** under the message box. The [prompt cache](statuses-and-limits.md#prompt-cache) timer uses the latest reported request. If that turn has no report, Spark drops the countdown.
2. After estimated expiry, Spark can start your next message from a summary if the context holds at least 100K tokens. Your transcript stays in the chat.
3. With automatic compaction off, choose **Start from a summary** or **Keep going** when asked.
4. To disable this trigger, open **Settings → Chats & autonomy → Context compaction** and turn off **Compact when the prompt cache has expired**.

This trigger skips Codex, [Terminal](terminals.md) sessions and turns waiting for input. The context limit and natural breaks apply independently, even when the cache looks warm. Check the work log for the reason.

**Next:** [Manage a long chat](compaction.md)
