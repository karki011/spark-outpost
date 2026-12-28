---
title: Try Pilot on your Mac
nav: Pilot
section: Mac app
type: how-to
order: 972
summary: Ask Scout to read an app, follow up and stop control.
---

Try Pilot on macOS 14 or later. About 3 minutes.

## Set up

1. Show [Spark Island](desktop-companion.md) under **Settings → General → Notifications**.
2. In **Settings → Assistant**, set up [Voice](voice.md) and [Mac control](mac-control.md#turn-it-on). Allow microphone and Accessibility access.
3. Open a new document in TextEdit. Type “The train leaves at noon.” Keep private documents out of view.

## Choose the AI

**Settings → Assistant → Voice → Pilot provider** shows the model. Change it under **Spark assistant → Advanced assistant settings**. [Jev](jev.md) can route simple requests.

For screen questions, enable **Screen awareness**. Start Ollama or install it with Homebrew. Without Homebrew, use **Get Ollama for Mac**, install it and choose **Check again**.

Download Qwen3-VL 2B (1.9 GB). Enable **Local vision** for **Ask locally**.

## Ask about the note

1. Use the Island voice shortcut and say “Read my TextEdit window.”
2. Check the request and choose **Start Pilot** on your Mac.
3. Review the app and action before approving. Your assistant provider can receive the content. Decline if the wrong window is active.

With wake listening enabled, select **Keep Pilot ready** at the start. For 90 seconds from Start, supported reads in the same app skip the start step. Each read still asks. Choose **End Pilot** to finish.

Claude and Codex can retain approved app content for 30 minutes between Pilot requests. App permissions end after each request.

## Stay in control

Use **Stop Pilot** to interrupt a task. Completed actions stay in effect. For eligible reads you can opt into [Voice ID confirmation](mac-control.md#use-pilot). A recording can fool Voice ID.

“Hey Spark, bring Clock to the front” skips Start Pilot. Say “Show me that same app again” within 90 seconds. “Close this window” can close every tab in that window.

Want to do the clicking yourself? Try “Guide me through Zoom In, then Zoom Out” in Preview.

**Next:** [Guide me](guide-me.md)
