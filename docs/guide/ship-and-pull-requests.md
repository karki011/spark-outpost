---
title: Ship a change
section: Camps and shipping
type: how-to
order: 750
summary: Commit, push or open a pull request from a chat, and choose whether pull requests open ready for review or as drafts.
---

Commit, push or open a pull request. About 2 minutes.

1. Open **Work → Changes → Open PR**, **Push branch** or **Commit**.
2. Choose **How to ship**: **Commit**, **Push** or **PR**.
3. Check the branch, files and **Pull request title**.
4. Select **Open PR**, **Push branch** or **Commit**.

![Ship this task with the PR option, branch and files](images/ship-panel-light.png)

Ship commits the task's own files, never secret files. Once a PR exists, the button reads **Update PR**. Nothing merges.

## When the agent publishes

Ask for a PR, or set **Full auto → PR**. The agent then publishes, dirty local work included. Your explicit “do not commit/push/open a PR” instructions win.

In threads: [stacks](stacked-pull-requests.md).

| First under the reply                                       | Meaning                                    |
| ----------------------------------------------------------- | ------------------------------------------ |
| **Opened pull request #12**                                 | Spark tracks it. Several: one line.        |
| "The branch was pushed, but no pull request was opened."    | Create it from the link.                   |
| "Pushed …"                                                  | You asked only to push.                    |
| **Push stopped by the pre-push check**, with its last lines | Nothing was pushed.                        |
| "Not published: …"                                          | Kept, not pushed. Ask again, or ship it.   |
| "HEAD changed …"                                            | Local HEAD changed; authorship unverified. |

The push uses your shell's logins; tokens never reach the agent. Without `gh`, the PR opens through your GitHub sign-in.

Chat and terminal pull requests appear above the composer and under **Links**. **Refresh** re-reads GitHub.

Each card there folds to its number, title, state and checks; the chevron opens the rest, remembered per chat. This chat's is open.

**Links** offers **Track here** for a pull request the agent only mentioned: tracked, not followed up. Another chat's shows **Opened in** it.

**PR is clean · ready to merge** under the row means checks pass with no review thread or follow-up item open. You merge; **See all ready** opens [the list](ready-to-merge.md).

## Ready for review or draft

In **Settings → GitHub**, set **Open pull requests as** to **Ready for review** (default) or **Draft**; or ask in your message.

**Next:** [Let Spark handle PR feedback](pr-follow-up.md)
