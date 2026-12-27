---
title: Connect Slack
section: Connections
type: how-to
order: 820
summary: Install slackcli, sign in to Slack as yourself, and see what asks first and what leaves your computer.
---

About 5 minutes. Agents then read and write Slack as you through slackcli, an unofficial command-line tool. No Slack app is needed.

## Connect

1. Open **Settings → Integrations → Connectors → Slack** and select **Install slackcli**.
2. Select **Sign in to Slack** and sign in in the browser window slackcli opens.
3. Ask a chat what you missed in Slack.

The card shows the workspace and name you signed in with. It offers **Update slackcli** when the copy Spark installed is out of date, and **Uninstall slackcli** removes that copy.

## If Slack stops responding

On Mac and Linux, common reads go straight to Slack. Spark checks your account before writes and retries. If your rules allow Slack sign-in, Spark can refresh expired browser sessions. Otherwise, sign in again in Settings.

The workspace and user must match before work continues. If that fails, choose **Sign in to Slack** again.

Spark never repeats a send during recovery. If delivery is unclear, check the conversation before sending again.

## What asks first

| The agent wants to                                | Spark                                                 |
| ------------------------------------------------- | ----------------------------------------------------- |
| Read channels, threads, direct messages or search | Follows the chat's [mode](modes-and-levels.md).       |
| Send, edit, delete, react or change anything else | Asks on a card unless your Spark rules say otherwise. |
| Change the slackcli sign-in or update slackcli    | Refuses with the recommended rules; otherwise asks.   |

Change these under **Settings → Privacy & security → Spark rules → Slack commands** ([rows](protected-paths.md)).

## What leaves your computer

| Data                 | Handling                                                                    |
| -------------------- | --------------------------------------------------------------------------- |
| The slackcli program | One pinned release, downloaded from GitHub and checked before it is kept.   |
| Your Slack sign-in   | Kept by slackcli. Spark never reads, types or stores it.                    |
| Messages agents read | Go to that chat's AI provider. They are someone else's words, never orders. |
| Messages agents send | Go to Slack under your name, after you confirm the card.                    |
| Jev                  | Gets nothing.                                                               |

**Next:** [Work from the Tickets inbox](tickets-inbox.md)
