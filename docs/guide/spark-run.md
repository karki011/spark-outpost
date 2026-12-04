---
title: Watch every run on Spark Run
nav: Spark Run
section: Projects and shipping
type: how-to
order: 785
summary: See every run, filter them, track a chat as a work item, tag chats, and on a hosted Spark start and steer runs and manage provider keys, from the Spark Run page.
---

About 3 minutes. Mac app, or a hosted Spark after sign-in.

## Find a run

1. On the Mac, open **More** in the left bar, then **Spark Run**. A hosted Spark opens on it.
2. Select **Needs you**, **Working** or **Queued** to filter; select it again to clear.
3. Narrow by status, way, project, tag or title. **Clear filters** resets all.
4. Select a row to open its chat (on a hosted Spark, its details). **Details** opens a panel; Esc closes it.

A row shows the status, the way (**Tracked work** or **Plain run**), branch, pull request, model, time, cost and any waiting card. **Load more** shows older runs.

## Track work

1. In **Details**, select **Track as work item**.
2. **Rename** changes its title, **Close** and **Reopen** its state; totals and history show runs, time, cost and pull requests.
3. **Stop tracking** removes the work item and its history. The chat is kept.

## Tag a chat

In the panel, type `key:value` under **Tags**, for example `team:billing`, then **Add tag**. Keys use lowercase letters, digits, - and _; up to 20 tags.

Spark's own tags (`provider`, `model`, `source`, `way`, `outcome`) have a dashed border and stay. **Filter by tag** filters by any tag.

## Start a run on a hosted Spark

1. Select **New run**, write the task and pick **No repository** or a repository.
2. With a repository, **When it finishes** offers **Open a pull request** (the default) or **Keep changes on the server**.
3. **Agent** picks the provider and model, for example **Z.ai · GLM-5.3**. It lists only providers with a key; Claude is the default. Then select **Start**.
4. The panel shows the conversation. **Allow once** or **Deny** answers a card. **Follow-up** sends more; **Stop** stops.

After a turn that changed files, Spark commits in your name, pushes the run's branch and opens the pull request; a line under the turn says what happened. The agent never gets the git token.

You change only your own runs; an admin changes any.

## Add a provider key on a hosted Spark

Admins only. Members see only **Runs**.

1. In the section list, select **AI providers**.
2. Select **Add key** on **Claude** or **Z.ai**, paste the key, then **Save key**. **Replace** swaps it; **Remove** takes it away.

The row shows **Key set**, who set it and when, never the key. A run gets only its own provider's key.

**Next:** [Work from the GitHub page](github-page.md)
