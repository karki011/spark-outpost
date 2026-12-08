---
title: Ready to merge and pinned repositories
nav: Ready to merge and pins
section: Projects and shipping
type: reference
order: 782
summary: The GitHub page's list of finished pull requests, why each is ready, and the side bar's filter and pins.
---

**Ready to merge** on the [GitHub page](github-page.md) is one list of every finished pull request. You merge on GitHub: Spark never merges and shows no merge button. Mac app only.

## Open the list

| From                  | Select                             |
| --------------------- | ---------------------------------- |
| The GitHub page       | **Ready to merge** under **Views** |
| Home                  | **N pull requests ready to merge** |
| A chat's clean PR row | **See all ready**                  |

Rows sit under their repository, the longest-ready first, with **Checks**, **Review**, **From chat** and **Ready for**. Select one for **Why it is ready**, the commit under **Checked**, **Open on GitHub** and **Open chat**.

A row leaves when a new commit, a failing check or a new comment arrives. The list never counts as Needs you, chimes or sends a push.

## What ready means

| Pull request                                 | Ready when                                                                                                                                                              |
| -------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Yours, owned by a chat, with PR follow-up on | Checks pass, no unresolved review thread, no change request, no open follow-up item, not a draft, no conflict, not behind its base, not stacked on an open pull request |
| Yours, with no chat or PR follow-up off      | GitHub's own state: checks pass, nothing unresolved, no required review missing. **From chat** and **Ready for** show a dash                                            |

## Almost ready

**Almost ready** under the list holds a chat's pull requests with exactly one condition missing.

| Row says              | It waits on                                         |
| --------------------- | --------------------------------------------------- |
| **Stacked**           | The pull request it builds on; merge that one first |
| **Follow-up running** | The chat's agent finishing its follow-up items      |
| **Checks running**    | Checks on the newest commit                         |
| **New commit**        | Spark checking the newest commit                    |

## Repositories in the side bar

| You want to       | Do this                                                                                   |
| ----------------- | ----------------------------------------------------------------------------------------- |
| Find a repository | Type in **Filter repositories**; it searches every name, folded ones included. Esc clears |
| Pin one           | Hover its row and select the star, or press P on it                                       |
| Reorder or unpin  | Right-click the row: **Pin** or **Unpin**, **Move up**, **Move down**                     |
| See the rest      | **Others** shows the six busiest; **Show N more** unfolds the others                      |

You can pin 5; they stay on top in pin order, even with no open pull request. A sixth is refused: **5 repositories are pinned. Unpin one to pin this.**

Beside a repository, the number is its open pull requests, and a tick with a number is how many are ready to merge. The filter does not change **Search pull requests**.
