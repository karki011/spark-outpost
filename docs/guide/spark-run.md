---
title: Watch every run on Spark Run
nav: Spark Run
section: Projects and shipping
type: how-to
order: 785
summary: See every run, filter them, track a chat as a work item, tag chats, and on a hosted Spark start and steer runs, from the Spark Run page.
---

About 3 minutes. Mac app, or a hosted Spark after sign-in.

## Find a run

1. On the Mac, open **More** in the left bar, then **Spark Run**. A hosted Spark opens on it.
2. Select **Needs you**, **Working** or **Queued** to filter; select it again to clear.
3. Narrow by status, way, project, tag or chat title. **Clear filters** resets all.
4. Select a row to open its chat (on a hosted Spark, its details). **Details** opens a panel; Esc closes it.

A row shows the status as an icon and a word, the way (**Tracked work** or **Plain run**), branch, pull request, provider, model, working time, cost and any waiting card. **Load more** shows older runs.

## Track work

1. In **Details**, select **Track as work item**.
2. **Rename** changes its title, **Close** and **Reopen** its state; totals and history show runs, time, tokens, cost, cards and pull requests.
3. **Stop tracking** removes the work item and its history. The chat is kept.

## Tag a chat

In the panel, type `key:value` under **Tags**, for example `team:billing`, then **Add tag**. Keys use lowercase letters, digits, - and _, once per chat, up to 20 tags.

Spark's own tags (`provider`, `model`, `source`, `way`, `outcome`) have a dashed border and can't be removed. **Filter by tag** filters by any tag.

## Start a run on a hosted Spark

1. Select **New run**, write the task, pick **No repository** or one of the Spark's repositories, then **Start**.
2. The panel shows the conversation, tool steps and status. **Allow once** or **Deny** answers a card; other cards say to answer them in Spark Outpost.
3. Type under **Follow-up** and **Send**, or select **Stop**.

You change only runs you started; an admin changes any. Runs never push or open pull requests.

To start a chat there from the Mac app, see [Run a chat on a hosted Spark](cloud-chats.md).

**Next:** [Work from the GitHub page](github-page.md)
