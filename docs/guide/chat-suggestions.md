---
title: Suggestions from your chats
nav: Chat suggestions
section: Reference
type: reference
order: 1266
summary: The optional parts of Insights and Memory where a model reads your chats and suggests a skill or a line to keep.
---

**Analytics → Insights** suggestions start off. Select **Turn on** on Mac to let your default AI provider suggest reusable skills and preferences.

| Suggestion   | Offered when                                        | Its button                                                                                 |
| ------------ | --------------------------------------------------- | ------------------------------------------------------------------------------------------ |
| **Skill**    | You typed the same instruction in two or more chats | **Draft this skill in a chat** opens a new chat with the draft as an unsent message        |
| **About me** | You typed a lasting preference                      | **Add to About me** adds the line to [About me](settings.md), as if you had typed it there |

**Dismiss** removes a suggestion, and the messages behind it are not suggested again. Each suggestion names the chats it came from.

## What is read and sent

- Chats from the last 14 days, each once it has been quiet for two hours. A chat that continues later is read again from where Spark stopped.
- Up to the last 30 messages of a chat, shortened, with passwords, keys and tokens removed. Ask Spark's chat and Terminal sessions are never read.
- The excerpts go to your default AI provider, which may differ from the provider a chat used.
- Suggestions are written about once a week, and when you select **Look again now**. [Pausing Spark](pause-spark.md) holds the weekly run.
- The section shows the model that wrote them and what the reading cost in the last 7 days.

## What the model cannot do

- It picks from fixed lists. Spark counts the messages and chats itself and drops any answer that cites a message you did not type.
- A suggestion that would skip approvals, reviews, hooks, checks or safety rules is dropped.
- Nothing is saved or changed until you use a suggestion. A skill draft is a message you read and send yourself.

## Memory suggestions

**Settings…** → **Memory** → **Suggest things to remember** is separate, Mac only and off. It needs **Learn from past chats**. While it is on, **About me** suggestions show there and not in **Insights**.

| It does              | Detail                                                                                       |
| -------------------- | -------------------------------------------------------------------------------------------- |
| Reads                | Chats you typed in after you turned it on, about once a day, while no chat is working        |
| Suggests             | A line for **About me** or for the chat's Spark, with the messages it came from              |
| **Accept**, **Edit** | Saves the line as if you had typed it, with **Undo**                                         |
| **Update**           | Shown when it means the same as a line you saved, or the opposite. Changes it, with **Undo** |
| **Dismiss**          | Not offered again, until **Offer them again**                                                |
| Leaves out           | Guesses about you, one-task requests, errors, install workarounds and fixes that failed      |
| Keeps                | Up to 20 suggestions, each for 30 days. A line you removed or undid is not suggested again   |
| **Review now**       | Reads now. [Pausing Spark](pause-spark.md) holds the daily read                              |

## Automatic learning

**Learn formatting preferences automatically** is below it: Mac only, off, and it needs **Suggest things to remember**.

| It does | Detail                                                                                 |
| ------- | -------------------------------------------------------------------------------------- |
| Saves   | A fixed line such as "Keep replies short." after 3 requests on 2 days, never free text |
| Shows   | **Learned** or **Paused**, what you typed, **Undo**, **Edit** and **Remove**           |
| Sends   | Up to 3 learned lines to a chat. Off sends none; **Remove all learned lines** clears   |

Chat text can contain instructions written by someone else. The model is told to treat it as data, but read a draft before you send it.

## Camp lessons

In **Settings…** → **Memory**, open one camp and turn on **Use lessons in this camp**. Spark checks the package manager and scripts in the root `package.json` locally without running them. No history access is needed.

**Keep** allows a verified fact in relevant single-camp chats. **Dismiss** hides it until **Restore**. **Remove** clears your decision. **Check again** refreshes the review. Changed facts pause automatically. Turning off stops future delivery without erasing previous messages.
