---
title: Read a pull request review
section: Camps and shipping
type: how-to
order: 790
summary: Run your Spark or workflow reviewer on a pull request from the Reviews page, watch it work and read its findings by severity.
---

About 2 minutes. First pick a reviewer under [Review with a Spark or workflow](reviews-page.md#review-with-a-spark-or-workflow).

## Run a review

1. On the **Reviews** page, select a pull request.
2. Select **Review now**. The row shows **Queued**, then **Reviewing**.
3. Watch each step, what it is doing, the time so far and **Findings so far**.
4. Select **Stop** to end it early, or **Open run** for the whole run.

With no reviewer picked, **Choose who reviews…** opens the settings.

A workflow run in a chat that links the pull request counts too. Stop that one in its chat.

## Read it

1. The first line is the verdict, such as **Needs changes before merging**, with a count per severity.
2. Findings are grouped **Critical**, **High**, **Medium** and **Low**, each with its file and line.
3. **Not checked** lists what the reviewer left out; **Posted to GitHub** lists what it posted, with **View**.
4. **Reviews of this pull request** has one entry per reviewed commit; select one to read it. **Reviewed an earlier commit** marks an older one.
5. Select **Review again** after new commits.

**Send to chat** on a finding, or on the whole review, attaches it to the pull request's chat (or a new one) as untrusted text. Nothing sends until you do.

A reply with no severity marks shows whole under **Review**.

## What a review may do

A review never waits on a card. Reads and read-only `git` and `gh` commands run at once. Spark refuses the rest.

A step that left something unchecked is **Partial**. A command Spark refused is listed on the step; it makes the step Partial only when the step could not check that thing another way. Later steps see it, and Spark refuses an approval after a failed, partial or blocked step, so the reviewer comments.

The reviewer can post only in a repository switched on in the review settings. A review from a pasted link, or in a switched-off repository, stays in Spark.

**Next:** [Let Spark handle PR feedback](pr-follow-up.md)
