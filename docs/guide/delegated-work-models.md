---
title: Choose models for delegated work
nav: Models for delegated work
section: Connections
type: how-to
order: 865
summary: Pick the Light, Medium and Heavy models a chat's agent gives its sub-agents, and see how the agent decides between them.
---

You'll pick the models a chat's agent uses when it hands parts of a job to sub-agents. About 1 minute.

## Pick the three models

1. In Settings, open **AI providers**, then the **Models** tab.
2. Find the provider's **Delegated work** panel.
3. Pick a model for **Light**, **Medium** and **Heavy**. **Suggested** uses Spark's pick.
4. Select **Reset to suggested** to undo your choices.

This is set on the Mac. A slot that says **Chat's model** runs on the chat's model. A chat picks up a changed choice on its next message, as a short note once in a Claude chat.

## How the agent uses them

The agent rates each part light, medium or heavy and passes that model to the sub-agent. Its reply ends with a table of the parts: who did each, on which model, what done meant and how it ended.

| Slot       | Used for                                      |
| ---------- | --------------------------------------------- |
| **Light**  | Searching, listing and running checks         |
| **Medium** | Routine edits with the decisions already made |
| **Heavy**  | Hard problems and the final review            |

It goes lighter than the chat's model only when the decisions are made and the result can be checked. When unsure, it doesn't go lighter.

Every part gets done criteria: the outcome, the check that proves it and what must not change.

A sub-agent stuck after three tries reports blocked. The agent hands that part to the next heavier model first, unless no heavier model is left, and asks you only when the decision is yours.

> **Note:** This is guidance the agent follows. Spark doesn't enforce the choice, and a model set in a sub-agent's own definition wins. Codex uses sub-agents only when your message asks it to.

**Next:** [Manage providers, models and Jev](providers-and-models.md)
