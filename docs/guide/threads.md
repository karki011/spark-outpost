---
title: Threads
section: Threads
type: concept
order: 610
summary: Pieces the camp conversation splits off, each under the chat that started it.
---

A thread is a piece the camp conversation splits off, and it reports back to it. A chat you start with **New chat** is not a thread. What you type in a thread is your message to it.

Only the camp conversation starts them: [ask it to split](split-into-threads.md). One level only: a piece can't split again.

## Find a thread

| Where                                              | What you see                                                                                                           |
| -------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------- |
| **Camps** side panel                               | Each camp's card: every chat, its threads indented under it                                                            |
| Camp line                                          | Its name, [leader](glossary.md#camp-leader), thread count and what its threads do, such as **1 needs you · 2 working** |
| Thread row                                         | A mark and its status word                                                                                             |
| **N done**                                         | Finished threads in one row per camp; **Show** lists them                                                              |
| **Lookout**, above your camps in the Camps sidebar | Every chat in every camp, grouped by status; filter by status                                                          |
| **History**, search, Home, island                  | A row marked **↳** with the camp conversation's name                                                                   |
| After the camp conversation is deleted             | A chat marked **was part of** and the camp conversation's name                                                         |
| Top of a thread                                    | **‹** and the camp conversation's name lead back; the status beside the title                                          |
| Camp conversation's Work panel, **Threads**        | Every thread by status, with its branch, pull request, model and what it waits for; **Open ›** on one that needs you   |
| First item in a thread                             | **Task from** the camp conversation: the task and what the thread started with                                         |
| Camp conversation's Work panel, **Links**          | Threads' pull requests, marked **↳** with the thread                                                                   |

Spark remembers **Show** for each camp.

## Statuses

| Status               | Means                                                           |
| -------------------- | --------------------------------------------------------------- |
| **Needs you**        | A card or question waits, or its last turn failed or stopped    |
| **Working**          | A turn is running or about to start                             |
| **Held**             | It has not started yet; see [when it starts](thread-reports.md) |
| **Ready for review** | It finished with an open pull request or kept changes           |
| **Done**             | Finished with nothing left to review, or archived               |
