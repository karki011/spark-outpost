---
title: Add another coding agent
nav: Other agents (ACP)
section: Connections
type: how-to
order: 875
summary: Install an agent from the ACP registry, or run any command that speaks ACP.
---

About 3 minutes. You end with another agent ready, on a Mac.

1. In **Settings → AI providers**, expand **Agents** and select **Add an agent**.
2. Under **From the registry**, search, then select **Install…**.
3. Check the address, size, sha256 and what runs. Select **Install**.
4. If it says **Needs sign-in**, select the button. In a terminal, select **Run it**, then **Test again**.
5. Select **Start a chat**.

**No checksum** means Spark can't check it: install it from its maker, then add its command.

## Use your own command

1. Select **Your own command**. Under **Found on this Mac**, select **Use**.
2. Otherwise enter a **Name**, **Command** and **Arguments**, often `acp`.
3. Select **Add and test**.

## Update, reinstall or remove

Open the agent. **Version** offers **Update…**, which tests the new version before switching, and **Reinstall** when the file is missing. Removing it deletes Spark's copy; its own settings and sign-in stay. See [what it contacts](privacy-and-secrets.md#what-leaves-your-computer).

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

## ACP v2 preview

In **Settings → Chats & autonomy → Agent sessions**, enable **ACP v2 preview** for all providers. Spark tries v2 on the next agent connection, falling back to v1 as needed. Running chats continue uninterrupted.

**Next:** [Start a chat and link a camp](start-a-chat.md)
