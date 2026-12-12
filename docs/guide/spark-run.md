---
title: Watch every run on Spark Run
nav: Spark Run
section: Projects and shipping
type: how-to
order: 785
summary: See every run, filter them, track a chat as a work item, tag chats, and on a hosted Spark start and steer runs from the Spark Run page.
---

About 3 minutes. Mac app, or a hosted Spark after sign-in.

## Find a run

1. On the Mac, open **More** in the left bar, then **Spark Run**. A hosted Spark opens on it.
2. Select **Needs you**, **Working** or **Queued** to filter; again to clear.
3. Narrow by status, way, project, tag or title; **Clear filters** resets.
4. Select a row to open its chat (on a hosted Spark, its details). **Details** opens a panel; Esc closes it.

A row shows the status, the way (**Tracked work** or **Plain run**), branch, pull request, agent and model, time, cost and any waiting card. **Load more** shows older ones.

## Track work

1. In **Details**, select **Track as work item**.
2. **Rename** changes its title, **Close** and **Reopen** its state; totals show runs, time, cost and pull requests.
3. **Stop tracking** removes the work item and its history, keeping the chat.

## Tag a chat

In the panel, type `key:value` under **Tags**, for example `team:billing`, then **Add tag**. Keys use lowercase letters, digits, - and _; up to 20 tags.

Spark's own tags (`provider`, `model`, `source`, `way`, `outcome`) have a dashed border and stay. **Filter by tag** filters by any tag.

## Start a run on a hosted Spark

1. Select **New run**, write the task and pick a repository or none.
2. With a repository, **When it finishes** offers **Open a pull request** (the default) or **Keep changes on the server**.
3. **Agent** picks the provider and model, from those with a [key](hosted-providers.md). Select **Start**.
4. The panel shows the conversation. **Allow once** or **Deny** answers a card; **Follow-up** sends more.

After a turn that changed files, Spark commits in your name, pushes and opens the pull request; a line says so. The agent never gets the git token.

You change only your own runs; an admin changes any.

**Next:** [Work from the Reviews page](reviews-page.md)
