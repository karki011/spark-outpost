---
title: Suggestions from your chats
nav: Chat suggestions
section: Reference
type: reference
order: 1266
summary: The optional part of Analytics → Insights where a model reads your quiet chats and suggests a skill or an About me line.
---

This part of **Analytics → Insights** is off until you select **Turn on**, on the Mac. When on, a small model from your default AI provider reads your chats and suggests things to set up once.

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

Chat text can contain instructions written by someone else. The model is told to treat it as data, but read a draft before you send it.
