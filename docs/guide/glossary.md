---
title: Glossary
section: Reference
type: reference
order: 1300
summary: One-line definitions of the words you see in Spark Outpost: agent, mode, autonomy, thread, worktree and more.
---

| Term                   | Means                                                                                  |
| ---------------------- | -------------------------------------------------------------------------------------- |
| **Agent**              | The coding AI: Claude Code, Codex or Z.ai.                                             |
| **Agent mode**         | The provider's own [permission setting](modes-and-levels.md#agent-modes).              |
| **Agent TV**           | A [live view](follow-a-turn.md#see-whats-happening) of a chat's agent.                 |
| **Artifact**           | An agent's page beside the chat; links ask first.                                      |
| **Approval card**      | A [card asking](answer-approvals.md) before a command or edit.                         |
| **Area**               | Related files on the Map: **Core**, **Shared** or **Feature**.                         |
| **Camp**               | A linked folder and its chats; once called a project.                                  |
| **Camp conversation**  | A camp's pinned chat that [splits work](split-into-threads.md).                        |
| **Camp leader**        | The Spark whose instructions run a camp's conversation: [Camp leader](#camp-leader).   |
| **Chat title**         | From your first message, then the agent's as it works. A name you set is kept.         |
| **Compaction**         | [Replacing](compaction.md) a long chat's context with a summary.                       |
| **Cost**               | A Work panel tab: spend, calls and time by agent, tool, MCP server and skill.          |
| **Effort**             | How hard the agent thinks: Low to Max.                                                 |
| **Jev**                | An [optional advisor](jev.md) from TypeSafe, used outside chats.                       |
| **MCP server**         | A tool server for agents, added in **Settings → Connectors → MCP servers**.            |
| **Stacked**            | A thread whose branch and PR [build on another's](stacked-pull-requests.md).           |
| **Publish step**       | Spark's one request to the agent to [push and open the PR](ship-and-pull-requests.md). |
| **Plugin**             | A Claude Code add-on you [turn on](use-claude-plugins.md) for Claude chats.            |
| **Protected path**     | [Something](protected-paths.md) that always asks or is refused.                        |
| **Ran without review** | An audited action in a mode that never asks.                                           |
| **Scout**              | Spark's blob, on Spark Island and the app's corner.                                    |
| **Ship**               | [Commit, push or open a PR](ship-and-pull-requests.md).                                |
| **Settle**             | [Marking a thread done](threads.md#settle-a-thread) yourself; **Reopen** undoes it.    |
| **Spark**              | The assistant layer around the agents; also a [named teammate](sparks.md) you make.    |
| **Spark autonomy**     | What Spark does with finished work: **Automatic** or **Full auto → PR**.               |
| **Spark Island**       | The Mac app's [panel](desktop-companion.md) atop the screen.                           |
| **Thread**             | A chat in a camp, [started](split-into-threads.md) by another chat or you.             |
| **Threads**            | A Work panel tab on a chat that [split a job](threads.md): its threads by status.      |
| **Sub-agent**          | A [helper](follow-a-turn.md#see-whats-happening) the agent starts itself.              |
| **SPARK.md**           | A [Spark's](sparks.md) instructions, followed in every chat.                           |
| **Work panel**         | The chat's side panel: to-do, plan, changes, cost.                                     |
| **Worktree**           | A repo copy on its own branch, one per chat.                                           |

## Camp leader

A camp may have one Spark as its leader. In the **Camps** side panel, open the camp's **⋯** menu, select **Camp leader** and pick a Spark, or **No leader**.

| When                                 | What happens                                                                     |
| ------------------------------------ | -------------------------------------------------------------------------------- |
| The next turn                        | The leader's instructions and skills run the camp conversation                   |
| A turn is running                    | It finishes as it started                                                        |
| The leader names a model or mode     | The camp conversation uses them from the next turn                               |
| The leader is on another agent       | The next turn starts there; the chat's history stays                             |
| The leader is on **Default**         | The camp conversation keeps your own agent, model and mode                       |
| You edit the leader's agent settings | The camp conversation follows them when no turn is running                       |
| You delete the Spark                 | The camp has no leader, and the camp conversation says so                        |
| Where you see it                     | **Led by** and its name on the camp line; its face on the camp's chats           |
| In the camp conversation             | A line such as **Juniper now leads this camp**, and **Camp leader** by the title |
| On a paired device                   | The menu shows the leader and **Manage on your Mac**                             |
| Never changes                        | Spark autonomy, the camp's folders, and what a thread copies when it starts      |
| **Talk to…**                         | Separate: it starts a new chat with a [Spark](sparks.md#talk-to-it)              |
