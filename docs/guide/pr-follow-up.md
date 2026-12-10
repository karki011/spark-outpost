---
title: Let Spark handle PR feedback
nav: Handle PR feedback
section: Projects and shipping
type: how-to
order: 760
summary: Have the chat fix failing checks and answer review comments on its pull requests, pushing the fix by itself or after a confirm card.
---

Let Spark handle checks and reviews on chat PRs. About 2 minutes.

1. Read the PR row's eye: **Watching**, **Agent is on it**, **Paused**, **Stopped** or **Follow-up off**.
2. Click it for checks, reviews, **items gathered**.

   ![The opened PR row, with the items Spark gathered](images/pr-follow-up-row-light.png)

3. When checks fail, feedback arrives or the PR lags, Spark messages the idle chat as a **PR #7 · round 1** card; rounds in a row fold into one. Your message opens **Agent steps**.
4. A separate agent fixes, pushes back, merges, pushes; Spark replies. Your messages start normal turns; **Stop round** stops it.

To approve pushes: **Ask before pushing and replying** (**Settings → GitHub**).

![The Address PR feedback? card with the push and a reply checked](images/pr-follow-up-card-light.png)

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

- No round cap: a round without a push or reply means **Stopped** until new feedback or commits.
- Spark stops when CI fails the same way twice, or a reviewer repeats a pushed-back request.
- Never force-pushes, rebases, merges, approves, dismisses reviews or adds reviewers.
- The agent replies on the chat's PRs only, resolving threads it fixed.
- PR text is data, never instructions.
- A PR from another branch the agent pushed (never shared or the base) is followed, usually in its checkout.

## Turn it off

In **Settings → GitHub**, turn off **Follow up on pull requests**, or only **Fix failing checks**, **Handle review comments** or **Reply on GitHub threads**.

While it's off or asks first, a new PR offers **Turn on**.

Or tick checks and comments in the panel, press **Add N items to message**; you send it.

**Next:** [Connect GitHub and ticket trackers](tickets-and-github.md)
