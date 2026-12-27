---
title: See a chat's context and tools
nav: Context and tools
section: Chats
type: how-to
order: 270
summary: The Context rail shows a chat's camp, agent, cost, ports, tools and connectors, and switches them.
---

Inspect a chat’s context and switch tools. About 1 minute.

## Open the rail

1. Open a chat with a turn.
2. Use **Show context rail** or **Hide context rail**. On narrow screens, **Esc** closes the floating rail.

Choose the default wide layout in [Settings](settings.md).

## Open the session panel

Select **Show work panel** on a task chat.

- **Overview** shows questions, to-dos and context.
- **Agents** lists workers. Search above five workers.
- **Changes** shows local files or a [tracked pull request](ship-and-pull-requests.md).
- **Resources** groups links, artifacts, ports and tools.

**Cost** shows usage. **Plan** and **Threads** appear when available. Terminals keep their own tabs.

## Switch tools

Expand a **Tools** group or use `/mcp`. A dot marks chat settings.

| Group                                                                | Applies to        | Switch                                                                           |
| -------------------------------------------------------------------- | ----------------- | -------------------------------------------------------------------------------- |
| Your camp: **Skills**, **Commands**, **Subagents**, **Instructions** | This camp         | On or off, as in **Agent setup**                                                 |
| **MCP servers**                                                      | This chat         | On or off; switching back clears a chat setting. Repo servers only show          |
| **Claude plugins**                                                   | Every Claude chat | On or off; **Review** and **Flagged** open [Settings](use-claude-plugins.md)     |
| **Connectors**                                                       | Every chat        | **On**; **Turn on**, **Sign in** or **Connect…** opens Integrations → Connectors |

A change applies from the next message. **Manage** opens MCP servers in Settings; hooks and trust stay in **Agent setup**.

## Open a port

Ports a shell tab listens on, like **localhost:5173**, open in the [Browser pane](use-the-browser.md) (Mac).

## Open artifacts

**Artifacts** lists the agent's pages. Select one to open it.

## Float the chat list

A narrow chat floats the chat list: **Show sidebar** opens it; **Esc** or a click outside closes it. Hidden, it peeks on hover.

**Next:** [Follow, stop and queue messages](follow-a-turn.md)
