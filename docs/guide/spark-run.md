---
title: Watch every run on Spark Run
nav: Spark Run
section: Projects and shipping
type: how-to
order: 785
summary: See every run on this computer, filter them, track a chat as a work item on a board and tag chats, from the Spark Run page.
---

About 3 minutes. Mac app, or a hosted Spark after sign-in.

## Find a run

1. Open **More** in the left bar, then **Spark Run**.
2. The counts show **Needs you**, **Working** and **Queued**. Select one to filter; select it again to clear.
3. Narrow by status, way, project, tag or chat title. The range starts at **Last 7 days**. **Clear filters** resets all.
4. Select a row to open its chat. **Details** opens a panel beside the list; Esc closes it. If the run leaves the list, the panel says so.

A row shows the status as an icon and a word: **Needs you**, **Working**, **Queued**, **Held**, **Ready for review**, **Done**, **Failed** or **Stopped**.

It shows the way (**Tracked work** or **Plain run**), branch, pull request, provider, model, working time and cost when known. A waiting card is named on its row; answer it in the chat.

**Load more** shows older runs.

## Track work on the board

1. Select **Details** on a row, then **Track as work item**.
2. Select **Board** at the top. Tracked work sits in a column for its status; empty columns shrink. Chats with no work item are under **No work item**.
3. In the panel, **Rename** changes the work item's title, **Close** and **Reopen** change its state, and totals and history show runs, working time, tokens, cost, cards asked and pull requests opened.
4. **Stop tracking** removes the work item and its history. The chat is kept.

## Tag a chat

In the panel, type `key:value` under **Tags**, for example `team:billing`, then select **Add tag**. Keys use lowercase letters, digits, - and _. Each key appears once per chat, up to 20 tags.

Spark sets `provider`, `model`, `source`, `way` and `outcome` itself; they show with a dashed border and can't be removed. Filter by any tag with **Filter by tag**.

**Next:** [Work from the GitHub page](github-page.md)
