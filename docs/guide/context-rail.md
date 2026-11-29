---
title: See a chat's context and tools
nav: Context and tools
section: Chats
type: how-to
order: 270
summary: The Context rail shows a chat's project, agent, cost, ports, tools and connectors, and switches them.
---

See what a chat's agent works with in the **Context** rail, and switch its tools. About 1 minute.

## Open the rail

1. Open a chat with at least one turn.
2. On a wide window the rail sits beside the thread; **Hide context rail** tucks it away.
3. In a narrow chat, or beside the Work panel, select **Show context rail** to float it over the thread.
4. **Esc** or a click outside closes the floating rail.

**On wide windows** in [Settings](settings.md) picks the rail, the Work panel or nothing.

## Read the rows

Each row is one line: project and branch, model and mode, files followed, autonomy, changes, pull request and checks, and cost. Hover a row for the full line.

## Switch tools

**Tools** shows each group on one line with how many are on; select one to open it in place. **More about** shows details; a dot marks chat settings. **+** → **Tools…**, or `/mcp`, opens the same list.

| Group                                                                   | Applies to        | Switch                                                                          |
| ----------------------------------------------------------------------- | ----------------- | ------------------------------------------------------------------------------- |
| Your project: **Skills**, **Commands**, **Subagents**, **Instructions** | This project      | On or off, as in **Agent setup**                                                |
| **MCP servers**                                                         | This chat         | On or off; switching back clears a chat setting. Repo servers only show         |
| **Claude plugins**                                                      | Every Claude chat | On or off; **Review** and **Flagged** open [Settings](use-claude-plugins.md)    |
| **Connectors**                                                          | Every chat        | **On**; **Turn on**, **Sign in** or **Connect…** opens Connections → Connectors |

A change applies from the next message. **Manage** opens MCP servers in Settings; hooks and trust stay in **Agent setup**.

## Open a port

Ports a shell tab listens on, like **localhost:5173**, open in the [Browser pane](use-the-browser.md) (Mac).

## Open artifacts

**Artifacts** lists the agent's pages. Select one to open it.

## Float the chat list

When a chat gets too narrow, the chat list floats too: **Show sidebar** opens it; a pick, **Esc** or a click outside closes it.

**Next:** [Follow, stop and queue messages](follow-a-turn.md)
