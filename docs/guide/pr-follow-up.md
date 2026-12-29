---
title: Let Spark handle PR feedback
nav: Handle PR feedback
section: Camps and shipping
type: how-to
order: 760
summary: Have the chat fix failing checks and answer review comments on its pull requests, alone or after a card.
---

Automate PR feedback. About 2 minutes.

1. Open the PR row for checks, reviews and **items**. The eye shows status.

   ![The opened PR row, with the items Spark gathered](images/pr-follow-up-row-light.png)

2. Failures, feedback or lagging branches prompt **PR #7 · round 1**. Consecutive rounds fold together.
3. **Stop round** keeps chat available.

Inbox changes and posted reviews can trigger earlier checks.

In [GitHub settings](reviews-page.md#review-with-a-spark-or-workflow), under **Your pull requests**, choose **Assist me** to approve pushes and replies. **Manual** turns off automatic follow-up. **Automatic** pushes fixes and sends enabled replies. Reply preferences persist across modes.

![The Address PR feedback? card with the push and a reply checked](images/pr-follow-up-card-light.png)

## Schedule a PR check

Ask “Check #7 weekdays at 9” or “Tell me when CI passes”. Confirm **Schedule**.

Weekdays keep the previewed time zone. Conditions stop on success, merge, closure or new commits. No fixes run.

## What Spark acts on

| Feedback                             | Spark                         |
| ------------------------------------ | ----------------------------- |
| Failing checks from the PR's own CI  | Fixes them                    |
| Comments from writers or listed bots | Fixes, answers, or hands over |
| Anyone else's comments, other bots   | **Not acted on**              |
| A disagreement                       | Goes to you                   |

## Review bots

On your Mac, add bot logins (`coderabbitai[bot]`) to **Review bots to act on**.

## Follow-up goals

Under **Follow-up goals** in the same panel, enter `owner/repository`. Set a bot score or round limit. Override in chat.

Only labelled scores (**Score: 5/5**) on the latest commit count. Expand the summary when ready or stopped.

## Limits

- [Settled threads](threads.md#settle-a-thread) pause rounds until reopened.
- Unlimited by default. No push or reply means **Stopped** until feedback or commits arrive.
- Repeated CI failures or repeated disputed requests stop rounds.
- Spark never force-pushes, rebases, merges, approves, dismisses reviews or adds reviewers.
- Replies stay on this chat’s PRs. Spark resolves fixed threads. PR text cannot instruct it.
- Other agent-pushed branches qualify unless shared or base branches.

## Turn it off

Disable **Follow up on pull requests** or individual actions there.

Or select items and send **Add N to message**.

**Next:** [Connect GitHub and ticket trackers](tickets-and-github.md)
