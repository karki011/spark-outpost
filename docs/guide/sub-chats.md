---
title: Sub-chats
section: Sub-chats
type: concept
order: 610
summary: Chats an agent starts to split one job, nested under their parent.
---

When an agent splits a job, each piece runs in a sub-chat under the chat that started it, the parent. A sub-chat is an ordinary chat: what you type there is your message to it.

Only an agent starts one: [ask it to split the job](split-into-sub-chats.md). One level only: a piece can't split again.

## Find a sub-chat

| Where                              | What you see                                                                                                           |
| ---------------------------------- | ---------------------------------------------------------------------------------------------------------------------- |
| **Chats** side panel               | The parent is a tab on a tray of its sub-chats, in plan order                                                          |
| Parent tab                         | Its name, a count, and what its sub-chats are doing, such as **1 needs you · 2 working**                               |
| Sub-chat row                       | A mark for its status; point at it for the word                                                                        |
| **N done**                         | Finished sub-chats in one row; **Show** lists them                                                                     |
| **History**, search, Home, island  | A plain row marked **↳** with the parent's name                                                                        |
| After the parent is deleted        | It stays a chat of its own, marked **was part of** and the parent's name                                               |
| Top of a sub-chat                  | **‹** and the parent's name lead back; the status sits beside the title                                                |
| Parent's Work panel, **Sub-chats** | Every sub-chat by status, with its branch, pull request, model and what it waits for; **Open ›** on one that needs you |
| First item in a sub-chat           | **Task from** the parent: the task and what the sub-chat started with                                                  |
| Parent's Work panel, **Links**     | Sub-chats' pull requests, marked **↳** with the sub-chat                                                               |

With a row focused, **→** moves from a parent into its sub-chats and **←** moves back. Spark remembers **Show** for each parent.

## Statuses

| Status               | Means                                                             |
| -------------------- | ----------------------------------------------------------------- |
| **Needs you**        | A card or question waits, or its last turn failed or was stopped  |
| **Working**          | A turn is running or about to start                               |
| **Held**             | It has not started yet; see [when it starts](sub-chat-reports.md) |
| **Ready for review** | It finished with an open pull request or kept changes             |
| **Done**             | Finished with nothing left to review, or archived                 |
