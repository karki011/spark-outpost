---
title: Check each thread
section: Threads
type: concept
order: 642
summary: Another model reviews a thread's work before its report.
---

When a thread changed code, a different model reviews its work before the report is sent. The thread reads **Working** with **Checking with …** meanwhile, and threads waiting on it stay **Held**.

| The check finds              | Spark                                                                                                |
| ---------------------------- | ---------------------------------------------------------------------------------------------------- |
| Nothing blocking             | Sends the report: **Checked by … · no blocking problems**                                            |
| Critical or High problems    | Asks the thread once to fix them, has the reviewer look again, reports                               |
| Problems still open after it | Reports them open, with why if the second look did not finish; the thread reads **Ready for review** |
| Nothing, as it could not run | Reports **Not checked** with why                                                                     |

The reviewer works in a read-only copy, so it can change nothing.

**Skip check** in the **Threads** tab, or **Stop** on the thread, ends the check. Before any findings the report goes unchecked. [Settling](threads.md#settle-a-thread) the thread ends it with no report.

After findings, the problems are reported open: unfixed if the fix had not started, unconfirmed if the second look had not finished.

Turn it off, or choose the reviewer, in **Settings → Chats & autonomy → Thread checks**. **Automatic** picks a strong model from another provider, or else another model of the same provider; it never picks the thread's own model.
