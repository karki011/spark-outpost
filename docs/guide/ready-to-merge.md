---
title: Ready to merge
section: Projects and shipping
type: reference
order: 782
summary: The Reviews page's list of finished pull requests, why each is ready, and what an almost ready one waits on.
---

**Ready to merge** on the [Reviews page](reviews-page.md) is one list of every finished pull request. You merge on GitHub: Spark never merges and shows no merge button. Mac app only.

## Open the list

| From                  | Select                             |
| --------------------- | ---------------------------------- |
| The Reviews page      | **Your pull requests**             |
| Home                  | **N pull requests ready to merge** |
| A chat's clean PR row | **See all ready**                  |

Rows sit under **Ready to merge**, the longest-ready first. Select one for **Why it is ready**, the commit Spark checked, **View on GitHub** and **Open chat**.

A row leaves when a new commit, a failing check or a new comment arrives. The list never counts as Needs you, chimes or sends a push.

## What ready means

| Pull request                                 | Ready when                                                                                                                                                              |
| -------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Yours, owned by a chat, with PR follow-up on | Checks pass, no unresolved review thread, no change request, no open follow-up item, not a draft, no conflict, not behind its base, not stacked on an open pull request |
| Yours, with no chat or PR follow-up off      | GitHub's own state: checks pass, nothing unresolved, no required review missing. the chat and how long it has been ready are left out                                   |

## Almost ready

**Almost ready**, the next group, holds a chat's pull requests with exactly one condition missing.

| Row says              | It waits on                                         |
| --------------------- | --------------------------------------------------- |
| **Stacked**           | The pull request it builds on; merge that one first |
| **Follow-up running** | The chat's agent finishing its follow-up items      |
| **Checks running**    | Checks on the newest commit                         |
| **New commit**        | Spark checking the newest commit                    |
