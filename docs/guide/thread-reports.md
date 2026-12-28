---
title: Reports and the wrap-up
section: Threads
type: concept
order: 640
summary: What a thread reports, when a waiting one starts, and the wrap-up.
---

When a [thread](threads.md) finishes its task, Spark sends the camp conversation a report, and a wrap-up after several.

## The report

| Part                                                                                            | Comes from                                                              |
| ----------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------- |
| **Status**                                                                                      | Spark. A failed, stopped or blocked thread reads **Needs you** with why |
| **Result**, **Changed**, **Risks**, **Blockers**, [**Suggested threads**](suggested-threads.md) | Its `spark_thread_result` call, or its reply, or **None stated**        |
| **Branch and pull request**                                                                     | Spark's own record: committed, pushed, pull request                     |
| **Also said**                                                                                   | The rest of its reply                                                   |

Request review reads **Ready for review**. With no result, Spark asks again, twice at most, unless stopped or failed.

It shows as a **Report** card with the status and **View thread**. A [check](thread-checks.md) adds a verdict.

A report is for the parent chat's agent and [never your message](chat-messages.md): it waits while that agent works, seldom while it only [waits on background work](background-tasks.md), and allows no push or pull request.

A turn it starts messages and stops only its own threads.

Typing in a thread only updates its row.

## When a Held thread starts

| It waits for                                                       | Spark                                                |
| ------------------------------------------------------------------ | ---------------------------------------------------- |
| Threads that all reported                                          | Starts it                                            |
| One that failed or was stopped                                     | Keeps it **Held**; **Start anyway** starts it        |
| One you deleted, archived or [settled](threads.md#settle-a-thread) | Stops waiting for that one                           |
| A thread it is stacked on                                          | First commits that chat's kept changes, never pushed |
| Anything, while Spark is paused                                    | Waits until you resume                               |

If that commit fails, it stays **Held**, even after **Start anyway**. See [Stacked pull requests](stacked-pull-requests.md).

## The wrap-up

Once no thread works or can start, the camp conversation gets a wrap-up. A single thread gets none.

| The wrap-up                    | Is                                                                       |
| ------------------------------ | ------------------------------------------------------------------------ |
| What Spark sends               | Each thread's status with Spark's record, and the order to merge         |
| The camp conversation's answer | A read-only turn: no file changes, no push, no pull request, in any mode |
| After you add threads          | One more wrap-up when those have ended                                   |
