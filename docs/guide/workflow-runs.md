---
title: Follow a workflow run
section: Sparks and workflows
type: how-to
order: 560
summary: Read a workflow without editing it, run it from the Sparks page, follow each step live, stop the run and find every past run.
---

Run a workflow and watch its steps finish. About 2 minutes.

## Run one

1. Open **Sparks**, then **Workflows**. A workflow's name opens a read-only view of its steps, schedule, triggers and recent runs.
2. Select **Run**. With no camp, steps can’t read files or run commands; **Run in chats…** picks a camp chat.
3. Read the line under the title: the run's state, steps done, time, tokens and cost.

In the editor, **Run** takes a message and camp. Or type `@` and a workflow [in a chat](workflow-in-chat.md).

## Read a step

1. Select a step under **All steps**. In the graph, a solid line means that hand-off happened.
2. Read its Spark, agent (with its tier, such as **Light**, when it ran on one), **Set by**, **Mode**, **Access**, time and **Output**. **Passed to** names who got its note.
3. Select **Open this step in the chat** to see everything it did.

| A step says   | It means                                                                  |
| ------------- | ------------------------------------------------------------------------- |
| **Waiting**   | Steps before it are not done.                                             |
| **Running**   | Its Spark is working.                                                     |
| **Needs you** | It asked to run something. Select **Open the card** and answer it there.  |
| **Done**      | It finished and passed its note on.                                       |
| **Failed**    | It failed. A step set to stop the workflow ends the run.                  |
| **Skipped**   | It never started, because a step before it failed or the run was stopped. |
| **Cancelled** | It was working when the run was stopped.                                  |

See also [Workflow steps](modes-and-levels.md#workflow-steps).

## Stop it, or look back

- **Stop** cancels working steps and skips the rest.
- **Outcome unknown** means Spark stopped mid-run. Read the chat before rerunning.
- **Runs**, beside **Workflows**, lists every run and Spark job with what started it. Filter by **Workflow** or **State**; a row has **Open chat**.
- A chat made only to hold a run is not in Chats, History or search. Its cards still need you.
- **Edit** → **Runs** adds skipped times and held publishes.

A paired device starts, follows and stops runs too.

**Next:** [Make a Spark](sparks.md)
