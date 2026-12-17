---
title: Watch background work
nav: Background work
section: Chats
type: how-to
order: 265
summary: See the commands Claude left running, read their latest output and stop one.
---

See what Claude is still running after its reply. About 1 minute.

When Claude moves a command to the background, **Background work** shows the task counts under the reply. For example, **1 running · 4 finished · 2 failed**.

The list stays with the turn after the tasks finish.

While the turn waits on a task, the working line reads **Waiting on 1 background task**. When all listed tasks are running, open **Background task details** above it to see the list.

1. Click the line to list each task: **Running**, **Finished**, **Failed** or **Stopped**, what it is for, its command and its time. Click it again to fold the list.
2. Click a task, or press **Enter** or **Space** on it, to open its last lines of output. They refresh every 10 seconds while the task runs and the task stays open.
3. A count in the output (tests, checks, 3 of 9) shows as a bar. **Last output 8 s ago** says how fresh it is.
4. **No output for 4m** is only a warning. Spark never stops a quiet task.
5. **Stop** ends that one task, where the agent allows it. Expand the list and choose **Stop all** to end the turn.
6. With the ACP v2 preview on, a working sub-agent's card has its own **Stop**, on your Mac. It ends that sub-agent and the turn goes on.

Output is read on your Mac, with secret values hidden. Paired devices see each task's status and command, not its output.

Without a task list, **Stop background tasks** or **Stop waiting** ends **Waiting on 1 background agent** or Claude’s **Sleeping until 10:48**.

**Next:** [Follow, stop and queue messages](follow-a-turn.md)
