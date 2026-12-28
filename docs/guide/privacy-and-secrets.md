---
title: Privacy and secrets
section: Understand Spark
type: concept
order: 1150
summary: Data sharing and redaction.
---

Spark stores chats locally.

## What leaves your computer

| Goes to                                                | What                                                                                                               | Stop it                                                             |
| ------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------- |
| **Your AI provider**                                   | Messages, voice questions, uploads, agent reads, [Pilot](pilot.md) content and [meeting](meetings.md) transcripts. | [`.sparkignore`](sparkignore.md) for files                          |
| **Claude**                                             | Installed plugins, once per version, for [review](use-claude-plugins.md#what-the-agent-review-sends).              | Uninstall it                                                        |
| **Jev**, if connected                                  | Redacted PR comments, turn facts, Map files, optional Pilot routing text.                                          | [Jev](jev.md#what-jev-reads)                                        |
| **GitHub, Atlassian, Linear, Cloudflare, MCP servers** | What you or agents send; clones; [Remote control](reach-with-cloudflare.md) through your tunnel.                   | Disconnect them                                                     |
| **Sites agents open**                                  | Addresses, typed text, cookies.                                                                                    | [Agent tools](modes-and-levels.md#agent-tools)                      |
| **Apple or Google push**                               | Encrypted notifications; sender contact.                                                                           | **Notify this device**                                              |
| **Slack**                                              | What agents send after you confirm.                                                                                | [Slack](connect-slack.md#what-leaves-your-computer)                 |
| **ElevenLabs**                                         | Reply text if enabled.                                                                                             | [Reply voice](voice.md) → **Forget key**                            |
| **Hugging Face**                                       | The speech model.                                                                                                  | [Voice](voice.md)                                                   |
| **ACP registry**, npm, PyPI, makers                    | Agent list at **Add an agent**, daily while installed; icons; downloads; npx/uvx starts.                           | [Remove](custom-agents.md#update-reinstall-or-remove)               |
| **Meetings, Google, Microsoft**                        | Meetings you **Join**; calendar reads, changes.                                                                    | [Calendar](calendar.md)                                             |
| **Spark Outpost team**                                 | Heartbeat; [shared](share-an-artifact.md) artifacts.                                                               | [Turn it off](mac-privacy.md#anonymous-heartbeat); **Stop sharing** |

Cloudflare receives GitHub webhooks including private PR text. Spark receives identifiers. To stop, delete the hook, revoke devices, unset `SPARK_GITHUB_GATEWAY_*` and restart.

## Key storage

- Keychain (**Spark Outpost**): provider, Jev, connector and MCP keys and tokens, saved sign-ins.
- CLI sign-ins stay local.

[Protect keys](sparkignore.md#keep-keys-out-of-chats).

## How Spark redacts secrets

Spark redacts detected keys, tokens, passwords and secret-file credentials in chats, logs and [Terminal recordings](settings.md#record-terminal-sessions). Hover over **Hidden** for details. Plain URLs and placeholders remain.

## What agents can't reach

- Anything in `.sparkignore`. [Secret files](protected-paths.md#secret-files) are readable, so your provider sees them. Ship commits neither.
- Through [Spark's own tools](spark-tools.md#what-the-tools-never-return): file contents, terminal output, secrets, keys.
- [Browser pane](use-the-browser.md): password and card fields, saved sign-ins. Cookies stay on this Mac.
- Secret-named shell variables (`NPM_TOKEN`).

## When you reset

**Settings → About → Reset** removes connector and MCP tokens, saved sign-ins; **Keep my API keys** keeps provider and Jev keys. [Start over](trouble-setup-and-reset.md#start-over).
