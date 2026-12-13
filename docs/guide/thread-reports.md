---
title: Reports and the wrap-up
section: Threads
type: concept
order: 640
summary: What a thread reports, when a waiting one starts, and the wrap-up.
---

When a [thread](threads.md) finishes its task, Spark sends the camp conversation a report. When every thread ends, it writes one wrap-up.

## The report

| Part                                          | Comes from                                                              |
| --------------------------------------------- | ----------------------------------------------------------------------- |
| **Status**                                    | Spark. A failed, stopped or blocked thread reads **Needs you** with why |
| **Changed**, **Result**                       | The thread's reply                                                      |
| **Branch and pull request**                   | Spark's own record: branch, committed, pushed, pull request             |
| **Risks**, **Blockers**                       | The thread's reply; **None stated** when it named none                  |
| [**Suggested threads**](suggested-threads.md) | The thread's reply                                                      |
| **Also said**                                 | The rest of its reply                                                   |

The camp conversation shows a folded **Report** with the thread's current status, unfolded for **Needs you**; its words are unchecked.

A report is for the camp conversation's agent and [never your message](chat-messages.md): it starts a turn there after any running one and allows no push or pull request. There the agent may message and stop only its own threads.

Typing in a thread updates its row only.

## When a Held thread starts

| It waits for                    | Spark                                                              |
| ------------------------------- | ------------------------------------------------------------------ |
| Threads that all reported       | Starts it                                                          |
| One that failed or was stopped  | Keeps it **Held** and says which one; **Start anyway** starts it   |
| One you deleted or archived     | Stops waiting for that one                                         |
| A thread it is stacked on       | First commits that chat's kept changes on its branch, never pushed |
| Anything, while Spark is paused | Waits until you resume                                             |

If that commit can't be made, it stays **Held**, even after **Start anyway** (on its **Threads** tab row). See [Stacked pull requests](stacked-pull-requests.md).

## The wrap-up

Once no thread works or can start, the camp conversation gets a wrap-up of newer threads.

| The wrap-up                    | Is                                                                       |
| ------------------------------ | ------------------------------------------------------------------------ |
| What Spark sends               | Each thread's status with Spark's record, and the order to merge         |
| The camp conversation's answer | A read-only turn: no file changes, no push, no pull request, in any mode |
| After you add threads          | One more wrap-up when those have ended                                   |
