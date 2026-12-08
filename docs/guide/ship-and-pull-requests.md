---
title: Ship a change
section: Projects and shipping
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

Ship commits only the task's own files, without secret files. Once a PR exists, the button reads **Update PR**. Nothing merges.

## When the agent publishes

Ask for a PR, or set **Full auto → PR**. After changes, the agent handles publishing, including dirty local work without a remote. Your explicit “do not commit/push/open a PR” instructions win.

In sub-chats: [stacks](stacked-pull-requests.md).

| First under the reply                                       | Meaning                                    |
| ----------------------------------------------------------- | ------------------------------------------ |
| **Opened pull request #12**                                 | Spark tracks it. Several: one line.        |
| "The branch was pushed, but no pull request was opened."    | Create it from the link.                   |
| "Pushed …"                                                  | You asked only to push.                    |
| **Push stopped by the pre-push check**, with its last lines | Nothing was pushed.                        |
| "Not published: …"                                          | Kept, not pushed. Ask again, or ship it.   |
| "HEAD changed …"                                            | Local HEAD changed; authorship unverified. |

The push uses your shell's logins; tokens never reach the agent. Without `gh`, the PR opens through your GitHub sign-in.

Chat and terminal pull requests appear above the composer and under **Links**, with checks, reviews and comments. **Refresh** re-reads GitHub.

**Links** offers **Track here** for a pull request the agent only mentioned in the chat's repositories: tracked, not followed up. Another chat's shows **Opened in** that chat.

**PR is clean · ready to merge** under the PR row means checks pass and no review thread or follow-up item is open. You merge; **See all ready** opens [the list](ready-to-merge.md).

## Ready for review or draft

In **Settings → GitHub**, set **Open pull requests as** to **Ready for review** (default) or **Draft**. Or ask for a draft in your message.

**Next:** [Let Spark handle PR feedback](pr-follow-up.md)
