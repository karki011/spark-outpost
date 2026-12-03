---
title: Come back to an idle chat
nav: Idle chats
section: Chats
type: how-to
order: 282
summary: What Spark does when you return to a large Claude chat after its prompt cache expired, and how to change it.
---

Return to a long chat without paying to re-read all of it. About 1 minute.

Claude keeps a chat's [prompt cache](statuses-and-limits.md#prompt-cache) for 5 minutes or 1 hour. After that, your next message re-writes the whole chat at full price.

So when the cache has expired and the chat holds 100K tokens or more, Spark starts your message from its own summary. Your transcript stays, and the work log says **Context compacted because the prompt cache had expired**.

1. Before you send, select **N% context** under the box. **Prompt cache** says **Expired** and what Spark does next.
2. With **Compact automatically at** off, **This chat’s prompt cache expired** asks first: **Start from a summary** or **Keep going**.
3. To always resume the whole chat, open **Settings → Chats & autonomy** and switch off **Compact when the prompt cache has expired**.

Not covered: Codex, [Terminal](terminals.md) sessions, and a cache that expires while a turn waits.

**Next:** [Manage a long chat](compaction.md)
