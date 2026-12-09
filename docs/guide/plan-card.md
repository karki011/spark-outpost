---
title: Plan before building
section: Approve and review
type: how-to
order: 320
summary: Have the agent plan first with /plan or Plan mode, approve its plan, and open the approved plan later.
---

The agent plans before changing anything. About 1 minute.

1. Type `/plan` and what you want, or set the chat's mode to **Plan** and ask for the change.
2. Read the plan in **Work**'s **Plan** tab, which opens once per chat unless the Browser or an artifact is showing.
3. Answer in the tab's bar: approve to build, or **No, keep planning**.

The chat reads **Planning**, then **Plan ready**; **Review** opens the tab. It shows the draft, the waiting version, then the **Agreed plan**, filling a wider Work panel with its bar kept on top.

Phones and paired devices keep the **Approve the plan?** card.

A mode that never asks, such as **Full access**, approves it at once.

While planning in **Auto** or **Bypass permissions**, commands that change no files run without a card; others still ask.

`/plan` plans for one turn. In a **Plan** chat every message runs in the agent's Plan mode, so nothing changes until you approve. It gets a worktree even for a question.

## The plan line

Spark has no plan card and saves no plan of its own. Without `/plan` or **Plan** mode the agent builds at once, and the steps it lists show under [**To-do**](follow-a-turn.md#see-whats-happening).

The plan you approve becomes the chat's agreed plan. The thread shows **Plan saved**; select it to open the plan in **Work**. A revised plan you approve is saved as a new version.

Approving names the chat after the plan's title, unless you renamed it or the chat has a linked ticket.

Codex's plan setting stops no edit, so `/plan` runs a Codex turn in **Read-only**: it replies with a plan and shows no line or draft; the **Plan** tab shows it waiting for review. Your next message builds.

Older chats keep lines such as **Plan saved · 4 pieces**.

**Next:** [Review, keep or revert changes](review-changes.md)
