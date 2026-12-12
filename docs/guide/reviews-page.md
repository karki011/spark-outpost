---
title: Work from the Reviews page
section: Projects and shipping
type: how-to
order: 780
summary: See the pull requests waiting for your review and your own on the Reviews page, search them or paste a link, and choose who reviews automatically.
---

About 2 minutes. Mac app only.

First [connect GitHub](tickets-and-github.md#connect-github). Until then the page shows **Open Connectors**.

## Find your pull requests

1. Select **Reviews** in the left bar; a dot means new activity.
2. **To review** lists **Review requested**, then **Reviewed by you**.
3. **Your pull requests** lists [**Ready to merge**](ready-to-merge.md), **Almost ready** and **Not ready yet**.

Each row shows its latest review, such as **Reviewing** or **Reviewed**. Spark checks every 2 minutes.

Drag the list's edge to resize it, or focus it and press ← or →. Double-click to reset.

## Search

Press ⌘F, or select **Search pull requests or paste a link**. Each word must match a title, number, author or repository, in both tabs. **Clear** or Esc ends the search.

Paste a pull request link and press Return to **Review this pull request**. It is listed under **Reviewed from a link**.

## Open a pull request

1. Select a row. This marks it seen.
2. Read [its review](review-pull-requests.md), or select **Review now**.
3. Select **View on GitHub**, **Open chat** or **Start chat**, which works on its branch where it can.

In a narrow window the page shows the list or the details; the button at the top goes back. Esc does too.

## Review with a Spark or workflow

1. Select the gear at the top, or open **Settings → GitHub**.
2. Under **Review with**, pick a Spark or workflow; its own instructions apply. None yet? **Add Pip**.
3. Under **Repositories**, switch on up to 10. **Add repository…** adds one that is not a camp.
4. Turn on **Review automatically**.

Requested reviews then start on their own, and again on new commits; drafts wait. A switched-off repository still lists its pull requests.

Camp repositories get a full checkout, others the diff. In a switched-on repository the reviewer may comment or approve; it never merges.

**Next:** [Read a pull request review](review-pull-requests.md)
