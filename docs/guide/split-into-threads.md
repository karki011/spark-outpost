---
title: Split a job
section: Threads
type: how-to
order: 620
summary: Ask the agent to split a job into threads, answer its plan card, and see what each piece starts with.
---

A project's camp conversation splits a job into [threads](threads.md), each with its own worktree, branch and pull request. About 2 minutes.

1. In **Chats**, select **···** on the project, then **Open camp conversation** (pinned, one per project).
2. Ask: "split this into threads".
3. In **Auto**, **Bypass permissions**, **Auto review** or **Full access** it starts them at once. In **Accept edits** it does when your message asked. Otherwise answer its **Start N threads?** card.
4. Read each row: title, project, branch, what it waits for, agent, model and effort. **Show each task ›** adds the tasks.
5. Select **Edit** to pick a piece's model and effort.
6. Select **Start**, or **Discard** to create nothing.
7. Open a thread in **Chats** or the **Threads** tab.

It can split again, also on a [suggested thread](suggested-threads.md). Other chats don't start threads; they suggest them.

## What each piece starts with

| It gets                         | From                                                                                          |
| ------------------------------- | --------------------------------------------------------------------------------------------- |
| Agent, model, effort, autonomy  | The parent chat as it is then, unless the agent chose another for that piece                  |
| [Mode](agent-mode.md)           | The parent's, never one that asks less often; another agent gets its closest mode at or below |
| Title, project and task         | The agent's plan. The task is the agent's text, [never your message](chat-messages.md)        |
| Its own branch                  | The default branch, or the branch of the piece it is **Stacked on**                           |
| **Held** instead of **Working** | A piece that is stacked on another, or starts after others                                    |

After the start the thread is yours: change its model, mode or autonomy there. Each one publishes under its own mode and [autonomy](spark-autonomy.md), and Spark never merges.

> **Note:** The parent's agent can stop a thread's turn (`spark_stop_chat`) and message it. It can't raise a thread's mode, and its task can't allow a push or a pull request. Agents see a chat's `parent` and `threads` in `spark_chats` and `spark_chat`.

**Next:** [Reports and the wrap-up](thread-reports.md)
