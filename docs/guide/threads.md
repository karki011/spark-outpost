---
title: Threads
section: Threads
type: reference
order: 610
summary: Pieces a chat in a camp splits off, each under the chat that started it.
---

A thread is a piece a chat splits off, and it reports back to that chat. A chat you start with **New chat** is not a thread. What you type in a thread is your message to it.

Any chat in a camp starts them: [ask it to split](split-into-threads.md). A chat with no camp can't: a thread needs its own worktree and branch. One level only: a piece can't split again.

## Organize your sidebar

- Open **Search & commands** to find a chat or tool. Pin a tool such as **Tickets** to keep it under **Pinned** on this device. Select its pin again to remove it.
- **Group sessions** lists chats by **Camps**, **Recent** or **Providers**. Choose **Camps** to keep threads with their parent chat.
- On a phone, open the sidebar and choose **Edit** for row actions.
- Open **History** to find archived chats. Choose **Back to active chats** to return.

## Find a thread

| Where                                              | What you see                                                                                                           |
| -------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------- |
| **Camps** side panel                               | Each camp's card: every chat, its threads indented under it                                                            |
| Camp line                                          | Its name, [leader](glossary.md#camp-leader), thread count and what its threads do, such as **1 needs you · 2 working** |
| Thread row                                         | A mark and its status word                                                                                             |
| **N done**                                         | Finished threads in one row per camp; **Show** lists them                                                              |
| **Lookout**, above your camps in the Camps sidebar | Filter all chats by status or explore the map                                                                          |
| **History**, search, Home, island                  | A row marked **↳** with its parent chat's name                                                                         |
| After the parent chat is deleted                   | A chat marked **was part of** and that chat's name                                                                     |
| Top of a thread                                    | **‹** and its parent chat's name lead back; the status beside the title                                                |
| Parent chat's Work panel, **Threads**              | Every thread by status, with its branch, pull request, model and what it waits for; **Open ›** on one that needs you   |
| First item in a thread                             | **Task from** its parent: the task and what the thread started with                                                    |
| Parent chat's Work panel, **Resources**            | Threads' pull requests, marked **↳** with the thread                                                                   |

Spark remembers **Show** for each camp.

## Explore your camps

**Lookout** brings your active chats together across camps. For a different session, choose **Search & commands → All sessions**. Choose **Filter chats** to narrow the list or maps. Open a row to respond in its chat.

**New results** shows the latest unread outcome per visible chat, including failed turns and passing PR checks. Opening the chat marks its updates as read.

Both maps show only camps with open chats that match your filters. Chats in **History** and hidden workflow runs don’t count.

In **Lookout**, choose **World map** to find a camp or chat. Use the arrow keys to pan and **Home** to fit all camps. Open a chat beside the map to reply without leaving it.

Choose **Explore camp world** to visit Pinewater Valley. Move with the arrow keys, press **M** to choose a camp or **E** to enter a nearby lodge. **List view** returns to the table.

**Light and weather** uses your clock by default. If you choose a city or use your location, Spark sends your search or approximate coordinates to Open-Meteo.

Weather refreshes every two hours while the map is visible. Leaving Lookout clears the selection. Minimizing Spark pauses the scene and sound.

## Statuses

| Status               | Means                                                           |
| -------------------- | --------------------------------------------------------------- |
| **Needs you**        | A card or question waits, or its last turn failed               |
| **Working**          | A turn is running, about to start, or waiting for a usage limit |
| **Held**             | It has not started yet; see [when it starts](thread-reports.md) |
| **Ready for review** | It finished with an open pull request or kept changes           |
| **Done**             | Finished with nothing left to review, or archived               |

A message to a thread waiting for a usage limit ends the wait.
