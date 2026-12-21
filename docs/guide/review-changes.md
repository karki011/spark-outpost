---
title: Review, keep or revert changes
nav: Review changes
section: Approve and review
type: how-to
order: 330
summary: Read the diff in the Changes drawer, undo a run or one file, and bring kept changes into your own checkout.
---

Keep or undo agent changes. About 2 minutes.

## Read the diff

1. Select the changed-lines chip in the chat header, or **⌘D**.
2. Pick a file, or type in **Filter files**.
3. Switch **Unified** and **Split**, select **Wrap** for long lines; **⌘F** searches.
4. **Esc** closes the drawer.

![The Changes drawer with the file list and a diff](images/chats-and-modes-diff-drawer-light.png)

With several repos, files group by repo and branch; **All repos** narrows to one.

A file git isn't tracking yet shows **U** and **untracked**.

Big, generated and binary files stay folded until **Load full file** or **Show diff**.

## Comment on lines

1. Select lines in the diff. The bar under it names them.
2. Select **Comment**, write what should change, **Add note**.
3. Repeat in any file. **Notes** lists them, with **Edit** and **Delete**.
4. Select **Add 2 to message**, then send.

The agent gets each file, line, code and note on send.

Notes stay, marked **In message**, to check the fix against. **Resolve** removes one; editing requeues it.

## Keep or revert

Spark keeps changes itself, in a **Changes kept** record: files, lines, commit, pull request.

| To                                   | Select                                                      |
| ------------------------------------ | ----------------------------------------------------------- |
| Undo a run                           | **Revert to before this run**, on a turn that changed files |
| Undo one file                        | **Revert file**, above its diff                             |
| Copy kept changes into your checkout | **Bring changes into** _branch_, expanded                   |
| Commit, push or open a pull request  | See [Ship a change](ship-and-pull-requests.md)              |

**Revert to before this run** restores the run's own files still as it left them. Ones changed since show as **Skipped**. Without a recorded end, use **Revert file**.

**Revert file** restores or deletes one file, refusing one changed since. Commits and pushes stay; the agent is told next turn.

Only the agent's own edits count: not changes from main, nor another chat's in the same folder. Without git, a command's changes go unseen.

Writes elsewhere show under **Changed outside this chat's folders**, uncounted.

**Next:** [Manage a long chat](compaction.md)
