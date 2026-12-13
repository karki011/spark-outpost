---
title: Reports and the wrap-up
section: Threads
type: concept
order: 640
summary: What a thread reports, when a waiting one starts, and the wrap-up.
---

When a [thread](threads.md) finishes its task, Spark sends the camp conversation a report. When every thread has ended, it writes you one wrap-up.

## The report

| Part                                          | Comes from                                                                                         |
| --------------------------------------------- | -------------------------------------------------------------------------------------------------- |
| **Status**                                    | Spark. A failed or stopped turn, or a thread that says it is blocked, reads **Needs you** with why |
| **Changed**                                   | The thread's reply                                                                                 |
| **Branch and pull request**                   | Spark's own record: branch, committed, pushed, pull request                                        |
| **Risks**, **Blockers**                       | The thread's reply; **None stated** when it named none                                             |
| [**Suggested threads**](suggested-threads.md) | The thread's reply                                                                                 |
| **Also said**                                 | The rest of its reply                                                                              |

A thread ends its reply with **Result:** done, partial or blocked. **Blocked** (or, with no Result line, changing nothing and naming a blocker) shows the thread as **Needs you** everywhere, with "It reported a blocker.", until a later turn reports otherwise. A check or review that found problems is done.

The camp conversation shows a folded **Report**; **Needs you** starts unfolded. Its words are unchecked.

A report is for the camp conversation's agent and [never your message](chat-messages.md): it starts a turn there, waiting in the queue while a turn runs, and allows no push or pull request. There the agent may message and stop only its own threads.

Typing in a thread later updates its row without waking it.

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
