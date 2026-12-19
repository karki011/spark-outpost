---
title: Add another coding agent
nav: Other agents (ACP)
section: Connections
type: how-to
order: 875
summary: Run chats on OpenCode or any agent that speaks ACP.
---

About 3 minutes. Install the agent first and sign in to it the way its own docs say.

1. In **Settings → AI providers**, expand **Agents** and select **Add an agent**.
2. Under **Found on this Mac**, select **Use** next to the agent. Spark fills its command and arguments from the ACP registry.
3. If it isn't listed, enter a **Name**, the **Command** (or **Choose file…**) and its **Arguments**, often `acp` or `--acp`.
4. Add **Environment** variables only if the agent's docs ask. Values that look like keys go to your keychain.
5. Select **Add and test**.
6. If it says **Needs sign-in**, select **Log in to** the agent, select **Run it** in the terminal, then **Test again**.
7. Under **Defaults for new chats**, pick the **Model**, **Mode** and **Effort**.

## What's different

Spark can't see inside another agent's own permission checks, so its chats are marked **Not reviewed by Spark**.

| Fact              | Detail                                                                                    |
| ----------------- | ----------------------------------------------------------------------------------------- |
| Steps             | Its permission requests show as cards; every other step is marked ran without review      |
| Spark tools       | Ones that act or send always ask with a card                                              |
| Not used for      | Ask, Plan, Ask Spark, reviews, workflows, threads and other background runs               |
| Publishing        | Spark sends no publish prompt; ask in your message and Spark's push tool asks with a card |
| Folder trust      | For Gemini, IBM Bob and Kimi Code, **Trust project folders in** the agent is on           |
| Found on this Mac | Spark reads program names only and runs nothing to find them                              |

When **Test** fails, it says why: not found, can't run, or started but didn't speak ACP, often a missing `acp` argument.

## ACP v2 preview

In **Settings → Chats & autonomy → Agent sessions**, enable **ACP v2 preview** for all providers. Spark tries v2 on the next agent connection, falling back to v1 as needed. Running chats continue uninterrupted.

**Next:** [Start a chat and link a camp](start-a-chat.md)
