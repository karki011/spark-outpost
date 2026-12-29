---
title: Ship a change
section: Camps and shipping
type: how-to
order: 750
summary: Commit, push or open a pull request from a chat, and choose whether pull requests open ready for review or as drafts.
---

Commit, push or open a pull request. About 2 minutes.

1. Open **Work → Changes → Open PR**, **Push branch** or **Commit**.
2. Choose **How to ship**.
3. Check branch, files and **Pull request title**.
4. Select **Open PR**, **Push branch** or **Commit**.

![Ship this task with the PR option, branch and files](images/ship-panel-light.png)

Ship commits only the task's own files, never secret files. Once a PR exists, the button reads **Update PR**. Nothing merges.

## When the agent publishes

Ask for a PR, or set **Full auto → PR**. The agent then publishes, dirty local work without a remote included. Your explicit “do not commit/push/open a PR” wins.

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

Find PRs above the composer or in **Resources** (**Links** in terminals). Expand a card for details. **Refresh** checks GitHub.

In **Changes**, switch between **This chat** and directly tracked PRs. PR diffs are read-only and host-only. Open GitHub for unavailable patches or files beyond 500.

**Resources → Track here** tracks mentioned PRs without automatic follow-up. **Opened in** identifies the owning chat.

**PR is clean · ready to merge** means checks pass and no review threads or follow-ups remain. [See all ready](ready-to-merge.md).

## Ready for review or draft

On the **GitHub** page, select the gear, open **Your pull requests** and set **Open pull requests as** to **Ready for review** (default) or **Draft**. Or ask for a draft in your message.

**Next:** [Let Spark handle PR feedback](pr-follow-up.md)
