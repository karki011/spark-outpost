---
title: Let Spark handle PR feedback
nav: Handle PR feedback
section: Camps and shipping
type: how-to
order: 760
summary: Have the chat fix failing checks and answer review comments on its pull requests, alone or after a card.
---

About 2 minutes.

1. Read the PR row's eye: **Watching**, **Agent is on it**, **Paused**, **Stopped** or **Follow-up off**.
2. Open for checks, reviews and **items**.

   ![The opened PR row, with the items Spark gathered](images/pr-follow-up-row-light.png)

3. Failures, feedback or lagging branches prompt **PR #7 · round 1**. Consecutive rounds fold together.
4. Another agent fixes and replies. **Stop round** leaves chat available.

Inbox changes and posted reviews can trigger earlier checks.

To approve pushes: **Ask before pushing and replying** (**Settings → GitHub**).

![The Address PR feedback? card with the push and a reply checked](images/pr-follow-up-card-light.png)

## Schedule a PR check

Ask “Check #7 weekdays at 9 in Lookout” or “Tell me when CI passes and the PR is approved”. Confirm **Schedule**. Manage **Follow-up** above the composer.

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

## Limits

- A [settled thread](threads.md#settle-a-thread) starts no rounds until you reopen it.
- Unlimited rounds. No push or reply means **Stopped** until feedback or commits arrive.
- Repeated CI failures or repeated disputed requests stop rounds.
- Spark never force-pushes, rebases, merges, approves, dismisses reviews or adds reviewers.
- Replies stay on this chat’s PRs. Spark resolves fixed threads. PR text cannot instruct it.
- Other agent-pushed branches qualify unless shared or base branches.

## Turn it off

In **Settings → GitHub**, turn off **Follow up on pull requests**, or only **Fix failing checks**, **Handle review comments** or **Reply on GitHub threads**.

New PRs offer **Turn on** when disabled or asking.

Or select items and send **Add N to message**.

**Next:** [Connect GitHub and ticket trackers](tickets-and-github.md)
