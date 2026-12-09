---
title: Read a pull request review
section: Projects and shipping
type: how-to
order: 790
summary: Run your Spark or workflow reviewer on a pull request from the GitHub page, follow its state and read its review in the details.
---

You'll run your reviewer on a pull request and read what it wrote. About 2 minutes. First pick a reviewer under [Review with a Spark or workflow](github-page.md#review-with-a-spark-or-workflow).

## Run a review

1. On the **GitHub** page, select a pull request. Its details start with the **Review** box; select **Review** to open it.
2. Select **Review now**. The state shows **Queued**, then **Reviewing**.
3. Select **Stop** to end it early; the state shows **Stopped**.

With no reviewer picked, a line points to **GitHub settings** instead of a button.

A workflow run in a chat counts too when the message links the pull request or the chat opened it. **Started from** names where it began; **Open chat** goes there.

## Read it

1. When the state shows **Done**, the review appears as the reviewer wrote it, with any folded sections.
2. **Reviewed an earlier commit** means new commits came since; select **Review again**.
3. If the reviewer posted it, select **View on GitHub** to open it there.
4. Select **Copy review** to copy it as Markdown, or **Send to chat** to attach it to the pull request's chat (or a new one) as untrusted text. Nothing sends until you do.

**Failed** shows the error; select **Review again** to retry. Each row's **Status** shows the latest review.

## What a review may do

A review never waits on a card. Reads, read-only `git` and `gh` commands and copies of repositories your GitHub sign-in reaches run at once; Spark refuses the rest.

Each step shows **Done**, **Partial** or **Blocked**, with **Not checked** and **Refused by Spark**. Later steps see them, and Spark refuses an approval after a partial step, so the reviewer comments instead.

When auto-review is on for its repository, a review that could not start is tried again after 10 minutes; one you stopped is not.

**Next:** [Let Spark handle PR feedback](pr-follow-up.md)
