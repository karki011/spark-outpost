---
title: Privacy and secrets
section: Understand Spark
type: concept
order: 1150
summary: Where your keys are stored, what leaves your computer and where it goes, and how Spark redacts secrets.
---

Chats, settings and code stay on your computer; keys stay in your keychain. Only what your provider, Jev and connected tools need leaves.

## What leaves your computer

| Goes to                                                | What                                                                                                                     | Stop it                                                             |
| ------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------- |
| **Your AI provider**                                   | Messages and attachments; files, output, Slack messages and events the agent reads; [meeting](meetings.md) transcripts.  | [`.sparkignore`](sparkignore.md) for files                          |
| **Claude**                                             | Each installed plugin, once per version, for its [review](use-claude-plugins.md#what-the-agent-review-sends).            | Uninstall it                                                        |
| **Jev**, if connected                                  | Redacted PR comments, short turn facts, Map file contents.                                                               | [What Jev reads](jev.md#what-jev-reads)                             |
| **GitHub, Atlassian, Linear, Cloudflare, MCP servers** | What you or an agent sends; clones; GitHub page avatars; [Remote control](reach-with-cloudflare.md) through your tunnel. | Disconnect them                                                     |
| **Sites agents open**                                  | Addresses, typed text, cookies there.                                                                                    | [Agent tools](modes-and-levels.md#agent-tools)                      |
| **Apple or Google push**                               | Encrypted notifications; sender contact.                                                                                 | **Notify this device**                                              |
| **Slack**                                              | Notifications, confirmed posts; never direct messages.                                                                   | [Slack data](connect-slack.md#what-spark-reads-stores-and-sends)    |
| **Hugging Face**                                       | The speech model, once.                                                                                                  | [Voice](voice.md)                                                   |
| **Meetings, Google, Microsoft**                        | The meeting you **Join**; calendar reads and changes.                                                                    | [Calendar](calendar.md)                                             |
| **Spark Outpost team**                                 | Anonymous heartbeat; [shared](share-an-artifact.md) artifacts.                                                           | [Turn it off](mac-privacy.md#anonymous-heartbeat); **Stop sharing** |

## Where your keys live

- Your Keychain holds, under **Spark Outpost**, provider, Jev, connector and MCP keys and tokens, saved sign-ins.
- A **Local CLI** sign-in stays in that CLI.

See [Keep keys out of chats](sparkignore.md#keep-keys-out-of-chats).

## How Spark redacts secrets

Chats, logs and [recorded Terminal sessions](settings.md#record-terminal-sessions) never keep keys, tokens, passwords or credential-like secret-file values (plain URLs and placeholders stay); a **Hidden** chip's tooltip says why.

## What agents can't reach

- Anything in `.sparkignore`. [Secret files](protected-paths.md#secret-files) are readable, so your provider sees them. Ship commits neither.
- Through [Spark's own tools](spark-tools.md#what-the-tools-never-return): file contents, terminal output, secrets, keys.
- [Browser pane](use-the-browser.md): password and card fields, saved sign-ins. Cookies stay on this Mac.
- Secret-named shell variables (`NPM_TOKEN`).

## When you reset

**Settings → About → Reset** removes connector and MCP tokens, saved sign-ins; **Keep my API keys** keeps provider and Jev keys. See [Start over](trouble-setup-and-reset.md#start-over).
