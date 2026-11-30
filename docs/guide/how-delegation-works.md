---
title: How the agent splits work
nav: How work is split
section: Understand Spark
type: concept
order: 1125
summary: The chat's agent leads, hands building work to sub-agents on your Light, Medium and Heavy models, and moves a stuck part one model up.
---

For building work, the chat's agent acts as the lead: it splits the job into parts and hands each to one of its own sub-agents, on the model you chose for that kind of work.

A sub-agent that gets stuck reports to the lead, which first tries a stronger model and asks you only when the decision is yours.

![How a delegated turn runs, from your message to the final report](images/delegation-flow-light.png)

## Who does what

| Who        | Does                                                                                                      |
| ---------- | --------------------------------------------------------------------------------------------------------- |
| You        | Pick the [Light, Medium and Heavy models](delegated-work-models.md) and send the message                  |
| Lead agent | Splits the work, writes what "done" means for each part, integrates and reports                           |
| Sub-agent  | Does one part on its model, up to three tries, then reports **done**, **blocked** or **partial**          |
| Spark      | Adds the instructions, applies your [agent mode](agent-mode.md) and rules to every step, and caps nothing |

## Which model gets which part

| Model  | For                                                                         |
| ------ | --------------------------------------------------------------------------- |
| Light  | Searching, listing and running checks                                       |
| Medium | Writing code and tests to a settled brief                                   |
| Heavy  | Hard problems, unclear causes, security-sensitive changes and final reviews |

## When something goes wrong

| What happens                            | What the lead does                                             |
| --------------------------------------- | -------------------------------------------------------------- |
| A sub-agent reports blocked             | Hands that part to the next heavier model, with what was tried |
| Blocked again, or the brief was unclear | Clarifies the brief or does the part itself                    |
| The decision is yours                   | Asks you                                                       |
| Something it named up front goes wrong  | Stops, revises the plan, then continues                        |

## What you see

A table of the parts (worker, model, what done means) as soon as work starts, the same table with a status at the end, and each worker in Agent TV with its model.

Questions and plans need no sub-agents and show no table. Parts that ship separately become [sub-chats](sub-chats.md).
