---
title: Threads
section: Threads
type: reference
order: 610
summary: Pieces a chat in a camp splits off, each under the chat that started it.
---

A thread is a piece a chat splits off; it reports back to that chat. A chat you start with **New chat** is not a thread. What you type in a thread is your message to it.

Any chat in a camp starts them: [ask it to split](split-into-threads.md). A chat with no camp can't: a thread needs its own worktree and branch. One level only: a piece can't split again.

## Organize your sidebar

- **Search & commands** finds a chat or tool. Pin a tool to keep it under **Pinned** on this device.
- **Group sessions** lists chats by **Camps**, **Recent** or **Providers**.
- On a phone, open the sidebar and choose **Edit** for row actions.
- **History** has archived chats; **Back to active chats** returns.

## Find a thread

| Where                                             | What you see                                                                                                               |
| ------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------- |
| **Camps** side panel                              | No thread rows; a parent's row says when one needs you or works                                                            |
| Camp line                                         | Its name, [leader](glossary.md#camp-leader), chat count and what chats and threads do, such as **1 needs you · 2 working** |
| **N done**                                        | Finished chats in one row per camp; **Show** lists them, remembered per camp                                               |
| Under the turn that started threads               | Their count and status; click to list them                                                                                 |
| Above the message box                             | Live threads; click to list them                                                                                           |
| **Lookout**, above your camps                     | Every chat by status, or the map                                                                                           |
| Pinned threads, **History**, search, Home, island | A row marked **↳** with its parent's name                                                                                  |
| After the parent is deleted                       | A row of its own, marked **was part of**                                                                                   |
| Top of a thread                                   | **‹** and its parent's name lead back; **2 of 5** switches thread; the status opens a menu                                 |
| Parent's Work panel, **Threads**                  | Every thread by status, with branch, pull request, model and what it waits for                                             |
| First item in a thread                            | **Task from** its parent, and what it started with                                                                         |
| Parent's Work panel, **Resources**                | Threads' pull requests, marked **↳**                                                                                       |

## Open a thread beside its chat

Click a thread under the turn that started it; it opens beside its parent as a full chat. **Open full width** keeps only the thread; **✕** closes it. On a phone or narrow window it fills the screen.

## Settle a thread

To mark a thread **Done**, open its title's status and choose **Settle**. Once it has stopped, its row has **Settle** too.

- Its running turn stops. Its branch and pull request stay.
- It sends no more reports, and threads waiting on it can start.
- **Reopen** or your next message there undoes it. A skipped report is not sent later.

The parent chat's agent may settle its own **Ready for review** or **Done** threads, following its mode. A line says why, with **Undo**.

## Explore your camps

**Lookout** lists active chats across camps. **Filter chats** narrows the list and maps.

**New results** shows each visible chat's latest unread outcome. Opening the chat marks it read.

**World map** finds a camp or chat: arrow keys pan, **Home** fits all camps, chats open beside it. **Explore camp world** visits Pinewater Valley: arrow keys move, **M** chooses a camp, **E** enters a lodge.

**Light and weather** uses your clock by default. If you choose a city or use your location, Spark sends your search or approximate coordinates to Open-Meteo, every two hours while the map is visible.

## Statuses

| Status               | Means                                                           |
| -------------------- | --------------------------------------------------------------- |
| **Needs you**        | A card or question waits, or its last turn failed               |
| **Working**          | A turn is running, about to start, or waiting for a usage limit |
| **Held**             | Idle, not started; see [when it starts](thread-reports.md)      |
| **Ready for review** | Finished with an open pull request or kept changes              |
| **Done**             | Finished with nothing left to review, settled or archived       |

A message to a thread waiting for a usage limit ends the wait.
