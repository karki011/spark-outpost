---
title: Pick a step's agent
section: Sparks and workflows
type: how-to
order: 595
summary: Set the agent, model, effort and mode for every step of a workflow or for one step, over each Spark's own settings.
---

Run every step on one agent and model, or one step on another. About 2 minutes.

## Set it

1. Open **Sparks**, then **Workflows**, and open a workflow.
2. In **Steps**, set **Agent for every step**: the agent, then **Model** and **Effort**. **Each Spark's own** keeps each Spark's choice.
3. Select a step and set **Agent for this step**, including its **Mode**.
4. Select **Save**. Step cards tag each setting **Workflow default**, **Step override**, **Spark's own** or **From the chat**, such as **Mode: Spark's own** or **Haiku 5.5 (step override)**.

The read-only view, **Agents** (steps not on the chat's settings) and a run's step list use these words. A mode reads like **Plan mode**; a blank one, **Mode from the chat**.

**Clear** and **Use the workflow default** remove a setting.

## Which one wins

| First that sets it          | Example                                  |
| --------------------------- | ---------------------------------------- |
| The chat's agent, for a run | `spark_workflow` with `assign`           |
| **Agent for this step**     | One step on Opus                         |
| **Agent for every step**    | The whole workflow on Sonnet             |
| The Spark                   | Its own provider, model, effort and mode |

For a [workflow used as a step](workflow-as-step.md), the outer step wins over everything inside it.

## When a step can't use it

- An agent you haven't set up: the editor says so with **Set it up**, and the step fails; the run still names it. Spark doesn't swap agents.
- A custom agent: the step fails; it can't keep a step's read-only rules.
- A **Mode** above the run's: an agent's change that raises a mode always asks you.

Edits, pushes and installs stay refused in every mode. See [Workflow steps](modes-and-levels.md#workflow-steps).

## In the file

A workflow or a step may have `"agent": { "provider": "claude", "model": "sonnet", "effort": "high" }`, and a step `agentMode` too. Use `tier` (`light`, `medium`, `heavy`) instead of `model` for your [delegated work models](delegated-work-models.md). See [Crew files](crew-files.md).

**Next:** [Follow a workflow run](workflow-runs.md)
