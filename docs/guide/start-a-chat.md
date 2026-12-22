---
title: Start a chat and link a camp
nav: Start a chat
section: Chats
type: how-to
order: 210
summary: Start chats, link camps and attach context.
---

About 1 minute.

## Start a chat

1. **Start chat in…** opens the picker. Choose a camp or **Without a camp**. **+** beside a camp skips the picker.
2. Type in **Message** and press **Enter**.

![A new chat with camp and branch under the message box](images/chats-and-modes-new-chat-light.png)

Pick **Terminal** for the native CLI: [Open a terminal](terminals.md).

Drafts stay editable while loading.

**More → Customize navigation** saves desktop and phone shortcuts separately.

## Link a camp

Without one, the agent works in a private folder.

1. Select **Choose camp**.
2. Pick a **Recent** folder, **Add folder…** or **Clone a repository…**.

Plain folders offer **Make it a git repository**.

![The message box with a linked camp, its branch and agent setup](images/chats-and-modes-project-light.png)

**Without a camp** unlinks it.

## Write a message

| Type or select                    | To                                                                                          |
| --------------------------------- | ------------------------------------------------------------------------------------------- |
| **@**                             | Add a file from the camp                                                                    |
| **/**                             | Run a command: `/plan`, `/review`, `/model`, `/effort`, `/mcp`, `/fresh`                    |
| **+** (**Add files and context**) | [**Upload a file**](attach-files.md), **Add a screenshot**, **Add from repo**, another chat |

**Sent** confirms receipt; **Retry** reuses the message ID.

Select text or open **+ → Formatting** for [Markdown shortcuts](keyboard-shortcuts.md#chats). **Exit code block** continues below. Find **Agent setup** under **…**.

A folder with hooks or MCP servers asks **Trust this folder?**: **Trust**, **Not now** or **Review**.

Links show as cards; nothing is fetched.

## Share a chat with another chat

Paste a link from **Chat actions → Copy chat link** into another chat; the agent can [read it](spark-tools.md), never change it.

Split big jobs into [threads](split-into-threads.md).

> **Tip:** Bring in a [Spark](sparks.md) teammate.

## Open two chats side by side

**⌥**-click a chat (**⌥Enter**) or use **Open in split**. Click a side to focus it; chats you open and **⌘D** follow. The other keeps working. **Open full width** keeps the right one; **✕** closes.

## Jump between sessions

1. Press **⌘⇧K** or **Sessions**.
2. Needs-you chats come first; Terminal sessions show steps and cost.
3. Filter by title, camp, agent, state or message.
4. **↑** **↓** and **Enter** open one, at a message match.

**Chat actions → Find in chat** [searches one](keyboard-shortcuts.md#find-in-a-chat).

**Next:** [Pick the model, effort and mode](agent-mode.md)
