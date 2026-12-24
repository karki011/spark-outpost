---
title: Let Spark handle PR feedback
nav: Handle PR feedback
section: Camps and shipping
type: how-to
order: 760
summary: Have the chat fix failing checks and answer review comments on its pull requests, alone or after a card.
---

Handle PR feedback automatically. About 2 minutes.

1. Click the PR row for checks, reviews and **items**.

   ![The opened PR row, with the items Spark gathered](images/pr-follow-up-row-light.png)

2. Failed checks, feedback or a lagging branch start a round. **Stop round** keeps chat available.

To approve pushes: **Ask before pushing and replying** (**Settings → GitHub**).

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

Items close when resolved, passing or reviewed again.

## Review bots

On your Mac, add bot logins (`coderabbitai[bot]`) to **Review bots to act on**.

## Follow-up goals

In **Settings → GitHub → Follow-up goals**, enter `owner/repository`. Choose a listed bot’s minimum score or a round limit. Override either from the chat’s PR row.

Only a labelled score like **Score: 5/5** in a review on the latest commit counts. When ready, capped or stopped below the goal, expand the summary for details.

## Limits

- A [settled thread](threads.md#settle-a-thread) starts no rounds until you reopen it.
- Unlimited by default. No push or reply means **Stopped** until feedback or commits arrive.
- Repeated CI failures or repeated disputed requests stop rounds.
- Spark never force-pushes, rebases, merges, approves, dismisses reviews or adds reviewers.
- Replies stay on this chat’s PRs. Spark resolves fixed threads. PR text cannot instruct it.
- Other agent-pushed branches qualify unless shared or base branches.

## Turn it off

Disable **Follow up on pull requests** or individual actions in **Settings → GitHub**.

Or select items and send **Add N to message**.

**Next:** [Connect GitHub and ticket trackers](tickets-and-github.md)
