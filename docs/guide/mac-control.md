---
title: Let agents use Mac apps
section: Mac app
type: how-to
order: 970
summary: Let an agent read another Mac app and press its buttons and menus, and see what it never does.
---

You'll let an agent read and press in other Mac apps, one app per chat. About 2 minutes.

## Turn it on

1. Open **Settings → Mac control**.
2. Switch on **Let agents control other Mac apps**.
3. Select **Ask macOS**, or **Open Accessibility settings**, and switch on **Spark Outpost**.
4. Come back to Spark; the card shows **Allowed**.

What the agent reads goes to the model provider. Paired devices never get Mac control.

## What asks and what never happens

| The agent                                                                                | Spark                                                       |
| ---------------------------------------------------------------------------------------- | ----------------------------------------------------------- |
| Reads or uses an app for the first time in a chat                                        | Asks in every mode: **Let the agent use … in this chat?**   |
| Presses a send, delete, submit or publish control, or Return or Enter on the focused one | Asks each time, in every mode                               |
| Presses anything else                                                                    | Follows the [agent mode](agent-mode.md), like Spark actions |
| Buys, pays, transfers or creates an account                                              | Refuses                                                     |
| Opens System Settings, passwords, a web browser, or Spark                                | Refuses; agents use the [Browser pane](use-the-browser.md)  |

Answer these cards on the Mac, or with a passkey on a [device you allow](answer-remotely.md); the agent is told you allowed it. Agents can't type into other apps yet.

## Use Pilot

With [Voice](voice.md) on, say “Pilot mode, zoom in once in Preview.” Click Scout, check the request and choose **Start Pilot**. Approve access on your Mac.

Pilot can open, scroll and read one app for this request. Each press asks again. Click **Stop Pilot** to cancel. Results stay on screen.

To change direction, say “Hey Spark, actually, check the stopwatch in Clock instead.” Give the full new task. Spark requests a stop and shows the replacement for review. Click **Start Pilot** again after the first task ends. Previous approvals don’t carry over. Stopping won’t undo actions already taken. Say “Hey Spark, never mind” to cancel without a replacement.

## Watch, take over and stop

- A panel names the app and the agent's last step.
- Moving the mouse or typing in that app pauses the agent until **Resume** or your next message.
- **Stop** on the panel, or **⌃⌥⌘.**, stops Mac control for the turn.
- Nothing happens while the screen is locked.

**Next:** [Answer an approval card](answer-approvals.md)
