---
title: Choose how much Spark does alone
nav: How much Spark does alone
section: Chats
type: how-to
order: 250
summary: Set Spark autonomy for a chat or for every new chat - keep changes automatically, or keep them and open a pull request.
---

Choose what Spark does with finished work. About 1 minute.

## For one chat

1. Link a camp.
2. Open the **Work** panel.
3. Pick a level under **Spark autonomy**.

![The Work panel with the Spark autonomy levels](images/chats-and-modes-autonomy-light.png)

| Level                        | What Spark does                                        |
| ---------------------------- | ------------------------------------------------------ |
| **Automatic**                | Keeps changes. You ship.                               |
| **Full auto → PR** (default) | Keeps changes, then has the agent open a pull request. |

Explicit publishing restrictions take precedence, also one written in a thread's task or a message from another chat. Such text can hold publishing back but never allow it. For a plan approval, use [Plan mode](plan-card.md).

The agent is asked to follow a restriction, yours included; Spark doesn't check it.

## For every new chat

Open **Settings → Chats & autonomy** and change **How much Spark does alone**.

## What doesn't change

- Nothing ever merges. **Full auto → PR** pushes only the chat's own branch.
- Approval cards and [protected paths](protected-paths.md) still wait for you.
- To review each step, pick an [agent mode](agent-mode.md#pick-the-agents-mode) that asks, such as **Manual**.

**Next:** [Follow, stop and queue messages](follow-a-turn.md)
