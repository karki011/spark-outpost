---
title: Pick the model, effort and mode
nav: Model, effort and mode
section: Chats
type: how-to
order: 230
summary: Pick a model, set how hard the agent thinks, turn on Fast mode, and choose what it may do without asking in one chat.
---

Choose the model, effort and permissions for one chat. About 1 minute.

## Pick a model

1. Select the model button in the message box. The picker opens on **Model**.
2. With several providers connected, switch **AI provider** at the top.
3. Pick a model; until you do, the chat runs your [default model](providers-and-models.md#change-defaults-or-the-default-provider).

![The model picker open on the Model tab](images/chats-and-modes-picker-light.png)

Models your sign-in can't use are left out; a pinned one shows **Unavailable** and **Switch to …**.

A pinned name such as `sonnet` runs the agent's current model of that name; the button shows the model that ran.

The agent's own default is marked, like **6.2 Sol (Codex’s default)**.

The agent picks a model for each sub-agent from your [Light, Medium and Heavy choices](delegated-work-models.md). Their cards show the model and effort each reports, with a **Different model** tag when it isn't the chat's model.

## Set the effort

1. Select the **Effort** tab.
2. Pick a level, from **Low** (quick) to **Max** (deepest, slowest and costliest).

The tab lists only the levels the chosen model has, so a model with none, such as Haiku 4.5, shows no levels.

## Turn on Fast mode

Under the **Model** or **Effort** list, turn on **Fast mode**. It shows only for a model that offers the provider's faster service tier, and may cost more or use more of your plan.

Spark estimates no cost for a Fast turn; a cost the agent reports still shows. **Settings → AI providers → Models** tags these models **Fast**.

## Pick the agent's mode

1. Select the **Permissions** tab, or the mode chip under the box.
2. Pick a mode under **Agent mode**. The provider's default has a **Default** tag.

![The Permissions tab listing Claude's modes](images/chats-and-modes-permissions-light.png)

What each mode allows: [Agent modes](modes-and-levels.md#agent-modes). A read-only mode never changes files: switch modes, then ask.

> **Important:** No mode switches off the [protected paths](protected-paths.md).

These choices apply to this chat only.

**Next:** [Choose how much Spark does alone](spark-autonomy.md)
