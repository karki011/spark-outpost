---
title: Threads
section: Threads
type: concept
order: 610
summary: Chats in a camp, listed flat under its camp conversation with a status word each.
---

Every chat in a camp is a thread. Pieces the camp conversation splits off report to it, their parent; one you start with **New thread** has none. What you type in a thread is your message to it.

Only a project's camp conversation starts them: [ask it to split](split-into-threads.md). One level only: a piece can't split again.

## Find a thread

| Where                                               | What you see                                                                                                         |
| --------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------- |
| **Camps** side panel                                | Each camp's card: the pinned **Camp conversation**, then its threads, flat                                           |
| Camp line                                           | Its name, a thread count and what its threads do, such as **1 needs you · 2 working**                                |
| Thread row                                          | A mark and its status word                                                                                           |
| **N done**                                          | Finished threads in one row per camp; **Show** lists them                                                            |
| **All threads** tab, or **Threads** in the left bar | Open threads in every camp by status; filter by camp or status                                                       |
| **History**, search, Home, island                   | A plain row marked **↳** with the parent's name                                                                      |
| After the parent is deleted                         | It stays a chat, marked **was part of** and the parent's name                                                        |
| Top of a thread                                     | **‹** and the parent's name lead back; the status beside the title                                                   |
| Parent's Work panel, **Threads**                    | Every thread by status, with its branch, pull request, model and what it waits for; **Open ›** on one that needs you |
| First item in a thread                              | **Task from** the parent: the task and what the thread started with                                                  |
| Parent's Work panel, **Links**                      | Threads' pull requests, marked **↳** with the thread                                                                 |

Spark remembers **Show** for each camp.

## Statuses

| Status               | Means                                                           |
| -------------------- | --------------------------------------------------------------- |
| **Needs you**        | A card or question waits, or its last turn failed or stopped    |
| **Working**          | A turn is running or about to start                             |
| **Held**             | It has not started yet; see [when it starts](thread-reports.md) |
| **Ready for review** | It finished with an open pull request or kept changes           |
| **Done**             | Finished with nothing left to review, or archived               |
