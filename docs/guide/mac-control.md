---
title: Let agents use Mac apps
section: Mac app
type: how-to
order: 970
summary: Let an agent read another Mac app and press its buttons and menus, and see what it never does.
---

About 2 minutes.

## Turn it on

1. Open **Settings → Mac control**.
2. Enable **Let agents control other Mac apps**.
3. Choose **Ask macOS** or **Open Accessibility settings**. Enable **Spark Outpost**.
4. Check for **Allowed**.

Your provider receives approved content. Paired devices cannot start Mac control.

## Approve chat actions

First use, sends, deletes, submissions, publishing and Enter always ask. Other presses follow [agent mode](agent-mode.md). Answer on Mac or by passkey on an [allowed device](answer-remotely.md).

Spark blocks agent control of external browsers, System Settings, password managers and Spark itself. It refuses purchases, transfers and account creation.

## Use Pilot

Try [Voice](voice.md) with “Open Calculator”. For reads, choose **Start Pilot**.

With screen awareness, ask “Where is the Zoom In button?” Choose **Point to**. Say “click it” and confirm in Scout.

Press Ask and say “Export demo color equals blue” to start Terminal with `DEMO_COLOR=blue`. Use only simple, non-secret values. Hands-free exports require an addressed Voice ID match.

With **Listen for Spark**, choose **Use Voice ID** on eligible opens and reads. Say the displayed phrase and code within 20 seconds. Recordings can fool Voice ID.

- Approve each app locally. Check the empty editor and text before **Type draft**. It may autosave.
- **Keep Pilot ready** allows same-app questions for 90 seconds from Start. Each read asks again.
- **Stop Pilot** cancels without undoing actions.

## Search YouTube by voice

“Hey Spark, in Chrome search YouTube for calculus.” Safari works too.

Confirm **Search YouTube**. Browsers may save searches.

Within 90 seconds say “Hey Spark, play the second one”. Confirm **Play video**.

## Close tabs and windows

“Hey Spark, close this tab” closes immediately. Last tabs stay open. “Close this window” closes the focused window, including its tabs. You handle save prompts.

## Take over

Locking blocks control. Stop with **⌃⌥⌘.** or choose **Resume** after taking over.

**Next:** [Answer an approval card](answer-approvals.md)
