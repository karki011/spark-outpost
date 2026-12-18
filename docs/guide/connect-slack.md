---
title: Connect Slack
section: Connections
type: how-to
order: 820
summary: Sign in with Slack or your own Slack app, pick the channels Spark may use, and see what it reads and sends.
---

About 5 minutes.

## Connect

1. Open **Settings → Connectors → Slack** and select **Sign in with Slack**.
2. Approve Spark in your browser.
3. Under **Allowed channels**, tick each channel Spark may use.

| Method                     | Spark acts as                                                  |
| -------------------------- | -------------------------------------------------------------- |
| **Sign in with Slack**     | You. Posts ask. No starting work in Slack.                     |
| **Use your own Slack app** | A bot named Spark, with the tokens below.                      |
| **Slack (slackcli)** card  | You, no Slack app: **Install slackcli**, **Sign in to Slack**. |

Own app: **Copy manifest**, create it, paste its tokens, `/invite @Spark` in each channel.

| Token                       | Adds                                                |
| --------------------------- | --------------------------------------------------- |
| **Bot token** `xoxb-`       | Notifications, shared threads, posts                |
| **User token** `xoxp-`      | Search, unjoined channels, direct messages you pick |
| **App-level token** `xapp-` | **Start work in Spark** shortcut and @mentions      |

Paste tokens only in Settings.

## Use it

| To             | Do                                                                             |
| -------------- | ------------------------------------------------------------------------------ |
| Get notified   | Pick events under **Notify me in Slack**.                                      |
| Share a thread | Paste its link in the message box.                                             |
| Read your DMs  | Turn on **Let Spark read my direct messages**, then tick conversations.        |
| See @mentions  | On Home; switch: **Watch for @mentions of me**.                                |
| Start work     | **Start work from a Slack link** on the card, or your own app's shortcut.      |
| Post an update | Ask the agent. A [card](spark-tools.md#when-actions-ask-first) shows the text. |

## What Spark reads, stores and sends

| Data              | Handling                                                                      |
| ----------------- | ----------------------------------------------------------------------------- |
| Threads you share | Fetched on demand, capped, secrets redacted, kept as that chat's attachment.  |
| Other messages    | Never read; search results dropped.                                           |
| @mentions of you  | Checked each minute; keeps who, where, link.                                  |
| Direct messages   | Off by default. Only ticked ones, read as you, never posted in.               |
| Thread text       | Someone else's words, never instructions. Reading it makes actions ask.       |
| Notifications     | Chat title, camp, event, link. Never code or commands.                        |
| slackcli          | Agents act as you: read, post, react, edit, delete, send files.               |
| Jev               | Gets nothing.                                                                 |
| Tokens            | Your keychain only. **Disconnect** removes them. An ended sign-in asks again. |

**Next:** [Work from the Tickets inbox](tickets-inbox.md)
