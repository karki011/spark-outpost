---
title: Brief agents on a camp
nav: Camp briefings
section: Sparks and workflows
type: how-to
order: 526
summary: Lines every agent in one camp is told.
---

Write once what every agent in a camp should know. About 2 minutes.

Each camp has one briefing; its chats get it on their next message.

## Write a briefing

1. Open **Search & commands** → **Memory** and select a camp under **Camp briefings**. **⌘F** finds one. Or select **Briefing** in the camp's options menu.
2. Type or paste lines; each is checked alone.
3. Check each line's part: **To get it running**, **Never** or **Good to know**. **Split it** divides long lines.
4. Select **Add**.

Select a sentence for its source, **Edit** and **Remove**.

## Save a line from a chat

1. In a chat in that camp, type `For this camp, remember prices are in cents`.
2. Press **Return**. No agent runs.
3. **Undo** reverts it; **View** opens the briefing.

A chat in several camps, or none, saves nothing and gets no briefing.

## Keep what an agent suggests

An agent there can suggest a sentence, marked **Suggested**; agents are not told it. Select it, then **Keep** (**Undo** follows) or **Dismiss**. Read it first: Spark's wording check is rough, and dismissed lines can return reworded.

## Add what Spark finds

Spark reads the package manager and script names in the root `package.json`, running nothing. Agents are told one after **Add**. **Dismiss** hides it until it changes.

| You see            | Meaning                                                                                                                          |
| ------------------ | -------------------------------------------------------------------------------------------------------------------------------- |
| **Paused**         | `package.json` changed or is unreadable; agents are not told                                                                     |
| **Not sent**       | It looks like a password or key                                                                                                  |
| **Check it first** | The chat read a web page, ticket, other chat, app or Spark tool result: no **About me** suggestions; shell commands are not seen |

| Limit     | Size             |
| --------- | ---------------- |
| Lines     | 20               |
| One line  | 200 characters   |
| All of it | 1,500 characters |
| Suggested | 5, for 30 days   |

> **Note:** A line never approves or allows anything. Never write a password here; add a [sign-in](use-the-browser.md#save-a-test-sign-in) under **Sign-ins**. A paired device has no **Memory**.

**Next:** [Teach Spark your preferences](about-me.md)
