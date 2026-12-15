---
title: Review, keep or revert changes
nav: Review changes
section: Approve and review
type: how-to
order: 330
summary: Read the diff in the Changes drawer, undo a run or one file, and bring kept changes into your own checkout.
---

Read what the agent changed and keep or undo it. About 2 minutes.

## Read the diff

1. Select the changed-lines chip in the chat header, or **⌘D**.
2. Pick a file, or type in **Filter files**.
3. Switch **Unified** and **Split**, select **Wrap** for long lines; **⌘F** searches.
4. **Esc** closes the drawer.

![The Changes drawer with the file list and a diff](images/chats-and-modes-diff-drawer-light.png)

With several linked repos the list groups by repo and branch; **All repos** narrows it to one.

A file git isn't tracking yet shows **U** and **untracked**.

Big, generated and binary files stay folded until **Load full file** or **Show diff**.

## Comment on lines

1. Select lines in the diff. The bar under it names them.
2. Select **Comment**, write what should change, **Add note**.
3. Repeat in any file. **Notes** lists them, with **Edit** and **Delete**.
4. Select **Add 2 to message**, then send.

The agent gets each file, its lines, code and your note when you send.

Notes stay, marked **In message**, to check the fix against. **Resolve** removes one; editing requeues it.

## Keep or revert

Spark keeps changes itself, in a **Changes kept** record: files, lines, commit, pull request.

| To                                   | Select                                                      |
| ------------------------------------ | ----------------------------------------------------------- |
| Undo a run                           | **Revert to before this run**, on a turn that changed files |
| Undo one file                        | **Revert file**, above its diff                             |
| Copy kept changes into your checkout | **Bring changes into** _branch_, expanded                   |
| Commit, push or open a pull request  | See [Ship a change](ship-and-pull-requests.md)              |

**Revert file** restores one file, or deletes one the run created. It refuses a file changed since; commits and pushes stay. The agent is told next turn.

Only edits in this chat's folders count and revert, not changes pulled from the main branch. Without git, only its edit tools' changes count; a command's go unseen.

Files it wrote elsewhere are listed under **Changed outside this chat's folders**, uncounted.

**Next:** [Manage a long chat](compaction.md)
