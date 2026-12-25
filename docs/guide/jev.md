---
title: Jev, the optional advisor
section: Understand Spark
type: concept
order: 1130
summary: What Jev decides and never does, what it reads, what it costs, and what happens without it.
---

Jev is an optional advisor from TypeSafe. It answers short questions outside your chats, never during a turn. Spark's rules take over when Jev is unsure or not connected.

## What Jev decides

| Job              | With Jev                                      | Without Jev                         |
| ---------------- | --------------------------------------------- | ----------------------------------- |
| **The Map**      | Labels each area.                             | Rules label the areas.              |
| **PR feedback**  | Sorts pull request comments.                  | Keyword rules sort them.            |
| **Spark Island** | Picks what a chat's short update says.        | Rules write the update.             |
| **Pilot**        | Recognises more ways to open or read one app. | Local rules handle simple requests. |

After connecting Jev, turn on **Settings → Voice → Route Pilot requests with Jev** to use it. This is off by default.

Spark routes direct commands like “Open Calculator” locally. For conversational phrases like “Bring Calculator to the front,” **Start Pilot** can ask Jev to classify the command with the app name replaced. Jev receives no audio.

If Jev is unavailable or takes longer than 350 ms, Spark uses local rules. Other requests continue through your usual Pilot provider. You still approve app access locally.

Jev never answers a chat, edits files, runs code, answers an approval card, loosens a mode, picks a model or checks a change. To add it, see [Connect Jev](providers-and-models.md#connect-jev).

![Settings on Jev's screen](images/jev-advisor-light.png)

## What Jev reads

| Sent                                                                      | Never sent                      |
| ------------------------------------------------------------------------- | ------------------------------- |
| Pull request comments and check names, for [PR feedback](pr-follow-up.md) | Keys and tokens                 |
| Short facts about a chat's latest turn, for its island update             | Tool output                     |
| Some file contents for [the Map](map.md#what-jev-reads)                   | Your full chat history          |
| Eligible Pilot commands with the app name replaced                        | Secret and `.sparkignore` files |

Everything is redacted first. TypeSafe doesn't train on it. Chat prompts and diffs are excluded.

## What it costs

TypeSafe bills your account by input tokens, well under $0.0001 a call. Pilot routing calls are billed by TypeSafe and are excluded from the Spark usage total.
