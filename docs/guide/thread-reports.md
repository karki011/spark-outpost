---
title: Reports and the wrap-up
section: Threads
type: concept
order: 640
summary: What a thread reports, when a waiting one starts, and the wrap-up.
---

When a [thread](threads.md) finishes its task, Spark sends the camp conversation a report. When every thread ends, it writes one wrap-up.

## The report

| Part                                                                                            | Comes from                                                              |
| ----------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------- |
| **Status**                                                                                      | Spark. A failed, stopped or blocked thread reads **Needs you** with why |
| **Result**, **Changed**, **Risks**, **Blockers**, [**Suggested threads**](suggested-threads.md) | Its `spark_thread_result` call, or its reply, or **None stated**        |
| **Branch and pull request**                                                                     | Spark's own record: committed, pushed, pull request                     |
| **Also said**                                                                                   | The rest of its reply                                                   |

Request review reads **Ready for review**. With no result, Spark asks again, twice at most, unless stopped or failed.

The camp conversation shows a folded **Report** with the thread's status, open for **Needs you**. A [check](thread-checks.md) adds a verdict.

A report is for the parent chat's agent and [never your message](chat-messages.md): it waits for any running turn and allows no push or pull request. There the agent may message and stop only its own threads.

Typing in a thread updates its row only.

## When a Held thread starts

| It waits for                    | Spark                                                |
| ------------------------------- | ---------------------------------------------------- |
| Threads that all reported       | Starts it                                            |
| One that failed or was stopped  | Keeps it **Held**; **Start anyway** starts it        |
| One you deleted or archived     | Stops waiting for that one                           |
| A thread it is stacked on       | First commits that chat's kept changes, never pushed |
| Anything, while Spark is paused | Waits until you resume                               |

If that commit can't be made, it stays **Held**, even after **Start anyway**. See [Stacked pull requests](stacked-pull-requests.md).

## The wrap-up

Once no thread works or can start, the camp conversation gets a wrap-up of newer threads.

| The wrap-up                    | Is                                                                       |
| ------------------------------ | ------------------------------------------------------------------------ |
| What Spark sends               | Each thread's status with Spark's record, and the order to merge         |
| The camp conversation's answer | A read-only turn: no file changes, no push, no pull request, in any mode |
| After you add threads          | One more wrap-up when those have ended                                   |
