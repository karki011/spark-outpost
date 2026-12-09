---
title: Plan before building
section: Approve and review
type: how-to
order: 320
summary: Have the agent plan first with /plan or Plan mode, approve its plan, and open the approved plan later.
---

The agent plans before changing anything. About 1 minute.

1. Type `/plan` and what you want, or set the chat's mode to **Plan** and ask for it.
2. Read it in **Work**'s **Plan** tab, which opens once per chat unless the Browser or an artifact shows.
3. Answer in the tab's bar: approve to build, or **No, keep planning**.

Or send what to change: the chat reads **Kept planning** and the agent revises the plan. A message queued while it still plans does this when the plan is ready, as the queue says.

A `/` command only queues; with another card waiting, your message asks after that card.

The chat reads **Planning**, then **Plan ready**; **Review** opens the tab, which shows the draft, the waiting version, then the **Agreed plan**.

Phones and paired devices keep the **Approve the plan?** card. A mode that never asks, such as **Full access**, approves at once. While planning in **Auto** or **Bypass permissions**, most commands that change no files run without a card.

`/plan` plans for one turn; a **Plan** chat plans every message, and gets a worktree even for a question.

## The plan line

Spark saves no plan of its own. Without `/plan` or **Plan** mode the agent builds at once, and its steps show under [**To-do**](follow-a-turn.md#see-whats-happening).

The plan you approve becomes the chat's agreed plan; **Plan saved** in the thread opens it. A revised plan saves as a new version.

Approving names the chat after the plan's title, unless you renamed it or it has a ticket.

Codex's plan setting stops no edit, so `/plan` runs a Codex turn in **Read-only**: it replies with a plan, with no line or draft; the **Plan** tab shows it waiting. Your next message builds.

Older chats keep **Plan saved · 4 pieces** lines.

**Next:** [Review, keep or revert changes](review-changes.md)
