---
title: Brief agents on a camp
nav: Camp briefings
section: Sparks and workflows
type: how-to
order: 526
summary: Lines every agent in one camp is told.
---

Write once what every agent in a camp should know. About 2 minutes.

Each camp has one briefing. Only its chats get it, on their next message.

## Write a briefing

1. Open **Search & commands** → **Memory** and select a camp under **Camp briefings**. **⌘F** finds one. Or select **Briefing** in the camp's options menu.
2. Type in the box, or paste several lines; each is checked alone.
3. Check the part each line goes in: **To get it running**, **Never** or **Good to know**. **Split it** divides a long line.
4. Select **Add**.

Select a sentence to see where it came from, and to **Edit** or **Remove** it.

## Save a line from a chat

1. In a chat in that camp, type `For this camp, remember prices are in cents`.
2. Press **Return**. No agent runs.
3. Select **Undo** to take it back, or **View** to open the briefing.

A chat in several camps, or in none, saves nothing.

## Keep what an agent suggests

An agent there can suggest a sentence, marked **Suggested**; agents are not told it yet. Select it, then **Keep** (**Undo** follows), or **Dismiss** so it is never suggested again.

## Add what Spark finds

Spark reads the package manager and script names in the camp's root `package.json`, without running anything. Agents are told one only after you select **Add**. **Dismiss** hides it until it changes.

| You see      | Meaning                                                                          |
| ------------ | -------------------------------------------------------------------------------- |
| **Paused**   | `package.json` no longer says this, or could not be read, so agents are not told |
| **Not sent** | The sentence looks like a password or key                                        |

| Limit     | Size             |
| --------- | ---------------- |
| Lines     | 20               |
| One line  | 200 characters   |
| All of it | 1,500 characters |

> **Note:** A line never approves or allows anything. Never write a password here; add a [sign-in](use-the-browser.md#save-a-test-sign-in) under **Sign-ins**. A chat in several camps gets no briefing, and a paired device has no **Memory**.

**Next:** [Teach Spark your preferences](about-me.md)
