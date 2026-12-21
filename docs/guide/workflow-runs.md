---
title: Follow a workflow run
section: Sparks and workflows
type: how-to
order: 560
summary: Read a workflow without editing it, run it, follow each step live, stop the run and find every past run.
---

Follow a run. About 2 minutes.

## Run one

1. Open **Sparks**, then **Workflows**. Search by workflow or Spark. Select the faces for actions or the name for details.
2. Select **Run**. With no camp, steps can’t read files or run commands; **Run in chats…** picks a camp chat.
3. Check progress, duration, tokens and cost under the title.

Alternatively, [mention a workflow in chat](workflow-in-chat.md).

## Read a step

1. Select a step. Solid lines show completed hand-offs.
2. Check its Spark, agent, access and **Output**. **Passed to** lists recipients.
3. Expand **Step activity** for saved tool calls, file edits, decisions and command output. **Open this step in the chat** shows the conversation.

| A step says   | It means                            |
| ------------- | ----------------------------------- |
| **Waiting**   | Waiting on earlier steps.           |
| **Running**   | Its Spark is working.               |
| **Needs you** | Select **Open the card** to answer. |
| **Done**      | Finished.                           |
| **Failed**    | May stop the run.                   |
| **Skipped**   | Never started.                      |
| **Cancelled** | Stopped mid-step.                   |

See also [Workflow steps](modes-and-levels.md#workflow-steps).

## Stop it, or look back

- **Stop** cancels working steps and skips the rest.
- **Outcome unknown**: Spark stopped mid-run. Read the chat before rerunning.
- **Waiting for usage limit · resumes at …**: a step hit a limit and reruns after the reset. **Stop** ends the wait.
- **History** opens **Runs** for that workflow. Filter by Spark, workflow, state, type or source. Search for a chat, camp, branch or pull request.
- **Runs** includes Spark jobs, temporary tests until discarded, and pull request reviews on the computer.
- Open a row, then expand **Run details** for IDs and times. New records include the starting camp and branch when known. **Export metadata** saves JSON without transcripts or command output.
- A chat made only to hold a run is not in Chats, History or search. Its cards still need you.
- **Edit** → **Runs** adds skipped times and held publishes.

A paired device starts, follows and stops runs too.

**Next:** [Make a Spark](sparks.md)
