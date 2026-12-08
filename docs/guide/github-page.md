---
title: Work from the GitHub page
section: Projects and shipping
type: how-to
order: 780
summary: See the pull requests that need you on the GitHub page, search them, read one's description and files, and start or open its chat.
---

About 2 minutes. Mac app only.

First [connect GitHub](tickets-and-github.md#connect-github). Until then the page shows **Open Connectors**.

## Find your pull requests

1. Select **GitHub** in the left bar; a dot means new activity.
2. **All pull requests** shows a folding section per group, **Needs your review** first.
3. Under **Views**, pick one group, such as **Needs fixes**; rows sit under their repository. Arrow keys move through the side column.
4. Under **Repositories**, select one to filter, again to clear, or [filter and pin](ready-to-merge.md#repositories-in-the-side-bar).
5. Pick **Last 7 days**, **14** or **30**. Spark checks every 2 minutes; **Refresh pull requests** checks now.

Columns show checks, status, author and age. Yours outside linked projects need a token or `gh` sign-in. Two or more bot review requests share a **Dependency updates** row.

## Search

Press / or select **Search pull requests**. Each word must match a title, number, repository, author, branch, label, ticket or the description's start. Paste an address to find it. Esc clears.

## Open a pull request

1. Select a row, or press ↓, ↑ and Return. This marks it seen.
2. Details start with the **Review** box, then **Open chat** (or **Start chat**, on its branch where it can) and **Open on GitHub**, then checks, size, the ticket and folded **Description**, **Changed files** and **More details**.

Drag the details' edge to resize. Wide windows reopen the last viewed. Esc closes.

## Review with a Spark or workflow

1. Select **Auto-review** at the top, or open **Settings → GitHub**.
2. Under **Review with**, pick a Spark or workflow; its own instructions apply. None yet? **Open Sparks**.
3. Turn on **Review automatically**: requested reviews run, again on new commits. Drafts wait.
4. **Reviewer may post to GitHub** allows posts on that pull request only; **Reviewer may approve** needs it, never merges. Its instructions decide.

The reviewer reads the repository when Spark can fetch it.

**Next:** [Read a pull request review](review-pull-requests.md)
