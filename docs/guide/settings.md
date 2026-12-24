---
title: Settings
section: Reference
type: reference
order: 1210
summary: Settings by group, with defaults and guides.
---

**Settings…** (⌘,). Search expands groups. ⓘ explains settings.

## General

| Section                     | Holds                                                                                                                                                                                    | More                                                    |
| --------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------- |
| **General**: profile        | **What should Spark call you?**, **Personality** (**Friendly**).                                                                                                                         | [Set up](getting-started.md#meet-spark-and-pick-a-look) |
| **Voice**                   | Mac: push to talk, **Speech model**, **Shortcut**.                                                                                                                                       | [Voice](voice.md)                                       |
| **General**: appearance     | **Automatic**, **Tint** (**Graphite**), **Increase contrast**. Terminals: [SF Mono](https://developer.apple.com/fonts/) or Menlo.                                                        | [Set up](getting-started.md#meet-spark-and-pick-a-look) |
| **Memory**                  | **Past chats**, [**Suggestions**](chat-suggestions.md#memory-suggestions), [**Learning**](chat-suggestions.md#automatic-learning), [**Camp lessons**](chat-suggestions.md#camp-lessons). | [Preferences](about-me.md)                              |
| **General**: privacy screen | Mac: **Lock Spark when I’m away** (off), **Code**.                                                                                                                                       | [Privacy](privacy-screen.md)                            |

### **Notifications**

| Row                                                                                                                                                           | Default                                                | More                                                    |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------ | ------------------------------------------------------- |
| **Morning brief**                                                                                                                                             | 7:00                                                   | Summary on **Home**                                     |
| **Status companion**                                                                                                                                          | **Show**                                               | [Island](desktop-companion.md#inside-the-app)           |
| Mac: **Show Spark Island**, **Spark Island size**, **Show in menu bar**                                                                                       | Off, **Full**, off                                     | [Island](desktop-companion.md)                          |
| **Dock badge and notifications**                                                                                                                              | On                                                     | [Island](desktop-companion.md#when-spark-island-is-off) |
| **Open requests by themselves**, **Island chimes**                                                                                                            | On, off                                                | [Island](desktop-companion.md#answer-a-card)            |
| **Hide in screen sharing**                                                                                                                                    | On                                                     | [Island](desktop-companion.md#turn-it-on-and-size-it)   |
| **Quick chat shortcut**, **Inbox shortcut**                                                                                                                   | ⌥Space (Windows: Ctrl+Shift+Space), ⌥⇧Space            | [Shortcuts](companion-quick-chat.md#change-a-shortcut)  |
| Mac app: **Add today’s calendar to the brief**, **Wrap-up reminder**, **Join opens**, **Meeting alerts**, **Alert at**                                        | On, 15 min, 10 min, **Center of the screen**, at start | [Calendar](calendar.md)                                 |
| **Join meetings automatically**, **Take notes when I join a meeting**, **Hold chimes during**, **Calendars that nudge**, **Meeting alerts on paired devices** | Off, off, **Focus blocks**, all, off                   | [Calendar](calendar.md)                                 |
| **Meeting provider**, **Meeting model**, **Meeting effort**                                                                                                   | Default, **Fast**, **Default**                         | [Meetings](meetings.md#choose-the-model)                |

### Spark assistant

**Spark assistant** sets [Ask Spark](companion-quick-chat.md#ask-spark)'s **Assistant name**, **Assistant face**, **Provider**, **Model** (**Fast (recommended)**: Sonnet 5.6), **Effort**, **When Ask Spark acts** (**Manual** or **Act**). **View conversation** opens its hidden chat.

## Agents

| Section                      | Holds                                                                                  | More                                                             |
| ---------------------------- | -------------------------------------------------------------------------------------- | ---------------------------------------------------------------- |
| **AI providers**             | Claude, Codex, Z.ai, **Custom endpoint**, **Agents** (**Version**); Jev (**Advisor**). | [Providers](providers-and-models.md), [Agents](custom-agents.md) |
| **AI providers**: **Models** | Cost and benchmarks.                                                                   | [Models](providers-and-models.md#read-the-model-cards)           |
| **Usage**                    | Tokens and cost per reply. **~** marks estimates.                                      | [Jev](jev.md#what-it-costs)                                      |

## Work

**Camps**: linked folders, **Add folder…**, [**Repos folders**](link-a-repo.md). Open one for trust, [**Where Spark works**](where-spark-works.md), **Saved sign-ins**, **Preview**.

**Chats & autonomy**

| Row                                                                       | Default                | More                                                   |
| ------------------------------------------------------------------------- | ---------------------- | ------------------------------------------------------ |
| **How much Spark does alone**                                             | **Full auto → PR**     | [Autonomy](spark-autonomy.md)                          |
| **Wait before going on without your answer**                              | **60s**                | [Approvals](approvals.md#if-you-dont-answer)           |
| **Warn at**, **Compact automatically at**, **Compact at a natural break** | 60%; 80%, on; on       | [Compaction](compaction.md#change-when-spark-compacts) |
| **Suggest a fresh chat at**                                               | $100                   | [Handoff](compaction.md#start-a-fresh-chat)            |
| **Compact idle conversations**                                            | On                     | [Compaction](compaction.md#compact-idle-chats)         |
| **Compact when the prompt cache has expired**                             | On                     | [Idle chats](expired-cache.md)                         |
| **While the agent is working, Enter**                                     | **Queues the message** | [Queue](follow-a-turn.md#queue-messages)               |
| **On wide windows**                                                       | **Context rail**       | Rail, panel, none                                      |
| **Collapse finished turns**                                               | On                     | [Turns](follow-a-turn.md#after-a-turn)                 |
| **Archive inactive chats**                                                | **After 2 days**       | [Chat list](statuses-and-limits.md#chat-list)          |
| **Code Mode**                                                             | On                     | [Below](#code-mode)                                    |
| **ACP v2 preview**                                                        | Off                    | [ACP](custom-agents.md#acp-v2-preview)                 |
| **Use my claude.ai connectors**                                           | Off                    | [Use](claude-connectors.md)                            |
| **Record Terminal sessions like chats**                                   | On                     | [Below](#record-terminal-sessions)                     |
| **Plugins**                                                               | Off                    | [Plugins](use-claude-plugins.md)                       |

**Custom instructions**: text or UTF-8 file, 16 KB.

### Code Mode

Agents combine Spark tools locally with cards. Off: direct tools only.

### Record Terminal sessions

With Spark’s mod, Claude [Terminal](terminals.md) turns keep tool calls, replies, changed files and audit. Secret-file values are hidden.

Other-branch and force pushes, protected files and outside writes are flagged. Not Codex.

**GitHub**:

| Row                                         | Default              | More                                                        |
| ------------------------------------------- | -------------------- | ----------------------------------------------------------- |
| **Open pull requests as**                   | **Ready for review** | [Ship](ship-and-pull-requests.md#ready-for-review-or-draft) |
| **Follow up on pull requests** and switches | On                   | [Follow-up](pr-follow-up.md#turn-it-off)                    |
| **Review automatically**, **Review with**   | Off                  | [Reviews](reviews-page.md#review-with-a-spark-or-workflow)  |

**Spark rules**:

| Row                                         | Default           | More                                    |
| ------------------------------------------- | ----------------- | --------------------------------------- |
| Publishing, GitHub commands, Files, Sending | Recommended rules | [Rules](protected-paths.md#spark-rules) |
| **Allowed gh commands**                     | None              | [Rules](protected-paths.md#spark-rules) |

## Connections

| Section                         | Holds                                                                                                                                      | More                             |
| ------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------ | -------------------------------- |
| **Connectors**                  | GitHub, Atlassian, Linear, [Slack](connect-slack.md), [Cloudflare](connect-cloudflare.md), Calendar (**Let agents read my calendar**: on). | [Connect](tickets-and-github.md) |
| **Connectors**: **MCP servers** | Off by default. Scope: all chats, camp or chat.                                                                                            | [Glossary](glossary.md)          |

**Hosted Spark**: [Cloud chats](cloud-chats.md).

**Mac control** (Mac app): **Let agents control other Mac apps**, Accessibility ([more](mac-control.md)).

**Browser pane** (Mac app): **Open links in**, signed-in sites, **Sign out of everything**, **Search engine**, **Archive tabs not shown for**, **Clear browser history**.

## About

**Health** ([more](trouble-setup-and-reset.md#check-health)). **About**:

| Part        | Holds                                                                                                 | More                                           |
| ----------- | ----------------------------------------------------------------------------------------------------- | ---------------------------------------------- |
| **Updates** | Mac app: version, **Channel**, **Download updates automatically**, **Check for updates**.             | [Updates](updates.md)                          |
| **Help**    | **Export diagnostics**, **Send feedback**. Mac app: **Logs folder**, heartbeat, **Full Disk Access**. | [Privacy](mac-privacy.md)                      |
| **Reset**   | Start over; **Keep my API keys**: off.                                                                | [Reset](trouble-setup-and-reset.md#start-over) |
