---
title: Workflows in a chat
section: Sparks and workflows
type: how-to
order: 550
summary: Follow a workflow run on the message box, fix its findings and run one workflow in several chats at once.
---

A workflow run shows as a line in the thread and, while running, in the band on the message box. About 2 minutes.

## Read the card

1. Select **Show** on the line, or the card's row.
2. Read the findings, Critical and High first; **Show N more** lists the rest.
3. Select **Fix** on a finding to quote it in the message box. Edit and send; nothing sends by itself.
4. When a step needs you, **Waiting for you** on the message box goes to its card.

Findings are last-step lines starting `[Critical]`, `[High]`, `[Medium]` or `[Low]`.

| The run                    | The card                                                   |
| -------------------------- | ---------------------------------------------------------- |
| Is working                 | Shows in the band with **Stop workflow**, not on the card. |
| Found something, or failed | Stays until you select ✕.                                  |
| Finished clean             | Leaves once you send another message.                      |

**View** beside **Waiting on N Sparks** opens the band.

**Steps** on the line lists each step's reply; **Open run view** shows the whole run. See [Follow a workflow run](workflow-runs.md).

## The chat's agent gets the report

Runs from **Run**, a schedule or a trigger work in the background. The report (the last steps' replies) reaches the agent as a later turn, queued as **Workflow report** until then. It never pushes. `@workflow` runs inside your turn.

## Pick the pull request

Add a pull request's link to your message to run on it; otherwise it takes the chat's newest open one.

## Run in several chats

1. In the left bar, open **More**, then **Sparks**, then **Workflows**.
2. Select **Run in chats…** on a workflow.
3. Tick the chats, add a message if you like, select **Run in N chats**.

Each chat runs at once in its own folder and branch. One that can't start says why; a second run in a chat waits.

**Next:** [Run a workflow on a schedule](workflow-schedules.md)
