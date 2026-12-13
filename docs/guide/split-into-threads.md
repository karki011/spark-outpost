---
title: Split a job
section: Threads
type: how-to
order: 620
summary: Ask for threads, answer the plan card, and see what each piece starts with.
---

A camp conversation splits a job into [threads](threads.md), each with its own worktree, branch and pull request. About 2 minutes.

1. In **Camps**, select the camp's **Camp conversation** row, or **Open camp conversation** (one per camp).
2. Ask: "split this into threads".
3. In **Auto**, **Bypass permissions**, **Auto review** or **Full access** it starts them at once. In **Accept edits** it does when your message asked. Otherwise answer its **Start N threads?** card.
4. Read each row: title, camp, branch, what it waits for, agent, model and effort. **Show each task ›** shows tasks.
5. **Edit** picks a piece's model and effort.
6. Select **Start**, or **Discard** to create nothing.
7. Open threads in **Camps** or **Threads**.

It can split again, also on a [suggested thread](suggested-threads.md). Other chats only suggest threads.

## What each piece starts with

| It gets                         | From                                                                                                     |
| ------------------------------- | -------------------------------------------------------------------------------------------------------- |
| Agent, model, effort, autonomy  | The camp conversation as it is then, unless the agent chose another for that piece                       |
| [Mode](agent-mode.md)           | The camp conversation's, never one that asks less often; another agent gets its closest mode at or below |
| Title, camp and task            | The agent's plan; the task is [never your message](chat-messages.md)                                     |
| Its own branch                  | The default branch, or the branch of the piece it is **Stacked on**                                      |
| **Held** instead of **Working** | A piece that is stacked on another, or starts after others                                               |

The thread is then yours: change its model, mode or autonomy there. Each publishes under its own mode and [autonomy](spark-autonomy.md), and Spark never merges.

> **Note:** The camp conversation's agent can stop a thread's turn (`spark_stop_chat`) and message it. It can't raise a thread's mode; its task can't allow a push or a pull request, only hold one back: write "don't push" or "no pull request" and the thread is asked to follow it. `spark_chats` and `spark_chat` show a chat's `parent` and `threads`.

**Next:** [Reports and the wrap-up](thread-reports.md)
