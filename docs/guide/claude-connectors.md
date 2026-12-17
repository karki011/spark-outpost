---
title: Use your claude.ai connectors
nav: claude.ai connectors
section: Connections
type: how-to
order: 845
summary: Let Claude chats use claude.ai connectors.
---

Claude chats can use the connectors from your claude.ai account. Off by default. About 1 minute. On the Mac.

## Turn it on

1. Connect Claude with the **claude** CLI and your Claude account, not an API key.
2. Open **Settings → Chats & autonomy → Agent sessions**.
3. Turn on **Use my claude.ai connectors**.

Claude chats get the connectors from their next turn. Ask the chat to use one, for example to search Slack.

## What Spark does with each call

| Call                     | What happens                                                                       |
| ------------------------ | ---------------------------------------------------------------------------------- |
| Any connector tool       | Follows the chat's [agent mode](agent-mode.md): at once in Auto, a card otherwise. |
| Every call               | Recorded in the audit and counted as sending data out.                             |
| What a connector returns | Treated as untrusted data.                                                         |

Spark can't tell a connector's read from a write, so pick **Manual** when you want a card before each one.

## Who gets them

Only ordinary Claude chats on a Claude account sign-in. Not Ask Spark, pull request reviews, Terminal sessions, Codex, an API key or a custom endpoint. On Windows the setting does nothing yet.

Add or remove connectors on claude.ai. Spark keeps no connector sign-in.

**Next:** [Sign in to an MCP server](mcp-sign-in.md)
