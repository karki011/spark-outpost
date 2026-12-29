---
title: Agent modes and autonomy levels
nav: Modes and autonomy levels
section: Reference
type: reference
order: 1220
summary: Every agent mode for Claude, Codex and Z.ai, what each allows, and the two Spark autonomy levels.
---

The agent's mode is the provider's own setting, under its names. To change them, see [Pick the mode](agent-mode.md#pick-the-agents-mode) and [Spark autonomy](spark-autonomy.md).

## Agent modes

| What it allows                  | Claude, Z.ai, custom   | Codex                | Cards you see                                                                                                              |
| ------------------------------- | ---------------------- | -------------------- | -------------------------------------------------------------------------------------------------------------------------- |
| Reads only                      | **Plan**               | **Read-only**        | None.                                                                                                                      |
| Asks before edits and commands  | **Manual**             | **Ask every time**   | One per edit and command.                                                                                                  |
| Edits freely, asks for commands | **Accept edits**       | **Workspace access** | One per command but `mkdir`, `touch`, `cp`, `mv`, `chmod` in camp folders (Workspace access: only outside them or online). |
| Decides what to ask             | **Auto**               | **Auto review**      | What the agent asks about.                                                                                                 |
| Never asks                      | **Bypass permissions** | **Full access**      | None from the agent.                                                                                                       |

| Provider              | Default mode    | Default effort |
| --------------------- | --------------- | -------------- |
| Claude                | **Auto**        | High           |
| Codex                 | **Auto review** | Medium         |
| Z.ai, custom endpoint | **Manual**      | High           |

## What Spark does in each mode

| Mode                                                                           | Spark                                                                                                       |
| ------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------- |
| Read-only modes                                                                | Runs read-only commands; refuses file changes.                                                              |
| Modes that ask                                                                 | Shows the agent's card and reason, adding no ask rules of its own.                                          |
| **Bypass permissions**, **Workspace access**, **Auto review**, **Full access** | Marks and flags [unreviewed actions](approvals.md#actions-that-ran-without-review), never stopping the run. |
| A mode Spark doesn't recognise                                                 | The agent decides when to ask.                                                                              |
| Every mode                                                                     | Enforces the [protected paths](protected-paths.md).                                                         |

Ordinary file reads and searches skip cards even outside the camp. Protected paths and pull request review limits still apply. Mode changes take effect immediately, including on pending reads.

## Agent tools

Agents' own tools, such as web search, follow the mode; web tools never open this computer's addresses.

Turn one off with `permissions.deny` in `~/.claude/settings.json`, a project's `.claude/settings.json` or managed settings; Codex: `config.toml`. Spark reads only `deny` and `ask` there.

## Autonomy levels

| Level                        | Plans                         | Keeping changes | Shipping                 |
| ---------------------------- | ----------------------------- | --------------- | ------------------------ |
| **Automatic**                | Only the agent's own approval | Kept by itself  | You ship                 |
| **Full auto → PR** (default) | Only the agent's own approval | Kept by itself  | Agent pushes, opens a PR |

The level doesn't choose [where the chat works](where-spark-works.md).

## Workflow steps

[A workflow can pick a step's agent](workflow-step-agents.md). Otherwise, where the Spark says **Default**:

| The run                                                               | Takes                                         |
| --------------------------------------------------------------------- | --------------------------------------------- |
| Trigger, **Before publish**, `@` in a chat, a run in an existing chat | The chat's; the step says **(from the chat)** |
| Started by an agent                                                   | The agent's chat's, copied to the run's chat  |
| **Run** into a new chat, a schedule's first run, a review, a test run | Yours; the step says **(your default)**       |

A step in a Bypass permissions chat runs reads and other commands without asking. Spark tools that act or send, like changing a ticket or a calendar event, don't take the chat's mode.

Edits, commits, pushes, pull requests and installs stay refused in every mode, and [Spark rules](protected-paths.md) still apply. [Triggered and scheduled runs may change files](workflow-triggers.md#let-runs-change-files) allows edits.

With **Steps may update the branch from its base**, a step on Claude in a chat's own worktree may bring in the base, in any run but Before publish:

- It merges, and rebases only while the branch isn't pushed, since that would need a force push.
- It may edit files to resolve conflicts, or abort. Pushes stay refused. Only you set this switch.

A step in a camp is told what started the run, the repository, the branch and its base, the changed files and the chat's open pull request. A scheduled step also gets commits that landed since the last scheduled run.

A run about another pull request, such as one linked in your message, runs its steps on a temporary copy of that pull request's code. Your chat's folder and branch stay as they are.

Spark deletes the copy and its changes when the run ends; the run's note says so. A pull request in a repository the chat hasn't linked isn't copied: Spark gives steps its GitHub diff.
