---
title: Privacy and secrets
section: Understand Spark
type: concept
order: 1150
summary: Where your keys are stored, what leaves your computer and where it goes, and how Spark redacts secrets.
---

Spark stores chats, settings and code locally.

## What leaves your computer

| Goes to                                                | What                                                                                                                 | Stop it                                                             |
| ------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------- |
| **Your AI provider**                                   | Messages, attachments, files, output, Slack messages and events the agent reads; [meeting](meetings.md) transcripts. | [`.sparkignore`](sparkignore.md) for files                          |
| **Claude**                                             | Installed plugins, once per version, for [review](use-claude-plugins.md#what-the-agent-review-sends).                | Uninstall it                                                        |
| **Jev**, if connected                                  | Redacted PR comments, short turn facts, Map file contents.                                                           | [Jev](jev.md#what-jev-reads)                                        |
| **GitHub, Atlassian, Linear, Cloudflare, MCP servers** | What you or agents send; clones; [Remote control](reach-with-cloudflare.md) through your tunnel.                     | Disconnect them                                                     |
| **Sites agents open**                                  | Addresses, typed text, cookies.                                                                                      | [Agent tools](modes-and-levels.md#agent-tools)                      |
| **Apple or Google push**                               | Encrypted notifications; sender contact.                                                                             | **Notify this device**                                              |
| **Slack**                                              | What agents send after you confirm.                                                                                  | [Slack](connect-slack.md#what-leaves-your-computer)                 |
| **Hugging Face**                                       | The speech model.                                                                                                    | [Voice](voice.md)                                                   |
| **ACP registry**, npm, PyPI, makers                    | Agent list at **Add an agent**, daily while installed; icons; downloads; npx/uvx starts.                             | [Remove](custom-agents.md#update-reinstall-or-remove)               |
| **Meetings, Google, Microsoft**                        | Meetings you **Join**; calendar reads, changes.                                                                      | [Calendar](calendar.md)                                             |
| **Spark Outpost team**                                 | Heartbeat; [shared](share-an-artifact.md) artifacts.                                                                 | [Turn it off](mac-privacy.md#anonymous-heartbeat); **Stop sharing** |

Cloudflare receives full GitHub pilot webhooks including private PR text. Spark receives identifiers. Delete the hook, revoke devices, unset `SPARK_GITHUB_GATEWAY_*` and restart Spark.

## Key storage

- Keychain (**Spark Outpost**): provider, Jev, connector and MCP keys and tokens, saved sign-ins.
- CLI sign-ins stay local.

[Keep keys out of chats](sparkignore.md#keep-keys-out-of-chats).

## How Spark redacts secrets

Chats, logs and [recorded Terminal sessions](settings.md#record-terminal-sessions) never keep keys, tokens, passwords or credential-like secret-file values (plain URLs and placeholders stay); a **Hidden** chip's tooltip says why.

## What agents can't reach

- Anything in `.sparkignore`. [Secret files](protected-paths.md#secret-files) are readable, so your provider sees them. Ship commits neither.
- Through [Spark's own tools](spark-tools.md#what-the-tools-never-return): file contents, terminal output, secrets, keys.
- [Browser pane](use-the-browser.md): password and card fields, saved sign-ins. Cookies stay on this Mac.
- Secret-named shell variables (`NPM_TOKEN`).

## When you reset

**Settings → About → Reset** removes connector and MCP tokens, saved sign-ins; **Keep my API keys** keeps provider and Jev keys. [Start over](trouble-setup-and-reset.md#start-over).
