---
title: Work from the GitHub page
section: Camps and shipping
type: how-to
order: 780
summary: See pull requests waiting for your review and your own, search or paste a link, and choose who reviews automatically.
---

About 2 minutes. Mac app only.

[Connect GitHub](tickets-and-github.md#connect-github), then choose **Search & commands → GitHub**. Spark checks every two minutes, even when you leave GitHub. With the gateway enabled, Spark groups updates for three seconds and checks at most once more per minute.

## Find a pull request

- **Inbox** separates requests that need you, active Spark reviews and clean reviews.
- **Bots** separates automated pull requests. **Reviewed** keeps recent results.
- **My PRs** groups your work by [merge readiness](ready-to-merge.md).

Select **View all** to expand a group. **Review desk** hides the list in wide windows. **All statuses** also lists queued reviews separately.

Toggle **Comfortable** or **Compact** for spacing. Drag the divider to resize, or focus it and press ← or →. Double-click to reset.

Press ⌘F to search titles, numbers, authors and repositories across lists. Paste a pull request link and press Return to review it. Esc clears search.

## Open a pull request

Select a row to mark it seen. Read [the review](review-pull-requests.md), select **Review now**, open GitHub or start a chat. J and K move forward and back. In narrow windows, Esc returns to the list.

## Review with a Spark or workflow

1. Select the gear (**GitHub settings**) and open **Incoming reviews**.
2. Under **Review with**, choose a Spark or workflow.
3. Search by owner or repository, or filter by enabled status. Enabled repositories appear first on opening. Switch on up to 10. **Add repository…** includes repositories outside camps.
4. Turn on **Review automatically**. Changes save automatically.

Requested reviews rerun on new commits. Drafts wait. Camp repositories get a checkout, others the diff. Reviewers may comment or approve but never merge. Disabled repositories stay listed.

**Your pull requests** in the same panel holds **Pull request automation**, **Open pull requests as** and [follow-up](pr-follow-up.md). Settings has no GitHub section on the Mac.

**Next:** [Read a pull request review](review-pull-requests.md)
