---
title: Cards
section: Reference
type: reference
order: 1230
summary: Every card Spark or an agent can show, what it means, its buttons, and whether it waits for you.
---

Cards wait at the end of the turn and on [Spark Island](desktop-companion.md#answer-a-card). Scrolled away, the line above the message box says **Waiting for you**.

## Approval cards

These come from the agent's mode, a [protected path](protected-paths.md) or its question, never go on alone.

| Card                            | Means                                                          | Buttons                                                              |
| ------------------------------- | -------------------------------------------------------------- | -------------------------------------------------------------------- |
| **Run** _command_**?**          | A command.                                                     | **Allow**, **Always allow**, **Always allow in this camp**, **Deny** |
| **Edit** _file_**?**            | A file edit.                                                   | **Allow**, **Always allow**, **Deny**                                |
| **Change agent instructions?**  | Edits `AGENTS.md`, `CLAUDE.md` and similar.                    | **Allow once**, **Allow for this chat**, **Deny**                    |
| **Change git hooks or config?** | Edits `.git/hooks`, `.git/config` or `git config`.             | **Hold to allow once**, **Deny**                                     |
| **Force push?**                 | Rewrites remote history.                                       | **Hold to force push**, **Deny**                                     |
| **Send a secret value?**        | A push, upload or typed site text holds a secret file's value. | **Hold to allow once**, **Deny** or **Don't**                        |
| **Claude has a question**       | One question at a time. A click or 1–9 answers and moves on.   | **Skip**; **Next** or **Send** for typed and choose-any answers      |
| **Codex has a question**        | Codex keeps working; an answer after its turn ends is dropped. | The same as Claude's                                                 |
| **Open this address?**          | A sign-in page, often an MCP server's; opens in your browser.  | **Open** (held if it holds a secret), **Don't**                      |

Spark adds no card around a build; the agent's [plan card](plan-card.md) is an approval card.

In **Bypass permissions** and **Full access**, the **Run** card "Spark could not tell where this command writes, so it asks" is skipped when Spark finds no write target outside the camp folders and no [rule](protected-paths.md#spark-rules) names `WriteOutside`.

A `WriteOutside` rule set to **allow** skips that card in every mode, **ask** keeps it and **deny** refuses the command.

In a command Spark can't read whole, text shaped like a write outside (`> /etc/x`, or `cp`, `mv` and similar before such a path) asks too, even inside quotes or a commit message.

Text shaped like a delete there (`rm /etc/x`) asks as a delete.

By default a write target outside the camp folders and a delete outside still ask there. A secret file follows its `SecretFile` rule.

**Allow for this session** covers later outside writes; deletes still ask. A `WriteOutside` allow rule stops the outside asks, not a secret-file rule. [Never ask](never-ask.md) stops your own rules' cards, not your company's.

## Around the result

Kept changes are a **Changes kept** record with **Revert**, not a card.

A Spark action that ran without asking is one line saying what it did, with **Open** for a link; hover it for why. A failed one keeps its card and **Try again**.

| Card                                                                     | Means                                                                                                                                   | Buttons                                                                                                                    | By itself?                                                            |
| ------------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------- |
| **Address PR feedback?**                                                 | PR fixes and replies ready.                                                                                                             | **Push and reply**, **Don't**                                                                                              | Only at **Full auto → PR**                                            |
| **This chat is almost full**                                             | Context nears its limit; auto-compaction is off.                                                                                        | **Compact now**, **Start a fresh chat with a summary**, **Keep going**                                                     | **Keep going** after [the wait time](approvals.md#if-you-dont-answer) |
| A Spark action, such as **Create this ticket** or **Change this event?** | An editable proposed action.                                                                                                            | The action's button, **Don't**                                                                                             | See [actions](spark-tools.md#when-actions-ask-first)                  |
| A flag, such as "… wrote outside the camp folders"                       | An action crossed a protected path, pushed another branch, sent data out, or pushed a [stacked](stacked-pull-requests.md) branch early. | **Revert**, **Got it**                                                                                                     | No; the run continues.                                                |
| **Spark refused** _command_                                              | A [Spark rule](protected-paths.md#spark-rules) refused it.                                                                              | **Allow … and retry**, **Allow once**, **Keep refused**                                                                    | No                                                                    |
| **Turn on “**_plugin_**” for Claude chats?**                             | An agent asks to turn a [plugin](use-claude-plugins.md) on or off.                                                                      | **Turn on** (**Hold to turn on** for **Review** or **Flagged**), **Don't turn on**; to turn off, **Turn off**, **Keep on** | No; only you, on the Mac or a [device](use-your-phone.md)             |
| **This turn was interrupted**                                            | Spark Outpost stopped mid-turn.                                                                                                         | **Continue from here**, **Start fresh**                                                                                    | No                                                                    |
