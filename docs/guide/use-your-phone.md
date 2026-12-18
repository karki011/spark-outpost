---
title: Control Spark from another device
nav: Use another device
section: Other devices
type: how-to
order: 1010
summary: Pair a device over Tailscale and choose what it may do.
---

Use Spark elsewhere; work stays on that computer. About 5 minutes. Needs Tailscale or [Cloudflare](reach-with-cloudflare.md).

1. **Search & commands → Remote control**. Enable Tailscale, HTTPS and remote control.
2. On the **Devices** tab, select **Pair a device**; scan or type the code at the address.
3. Check the codes match; **Confirm**.

**Passkey.** Select **Save a passkey for this device**, then **Sign in with a passkey** in another browser. It never pairs a new device. **Devices** has **Allow passkey sign-in**.

A device's **Actions**: **Rename**, **Send a test notification**, **Remove passkeys** and **Revoke**; **Remove old entry** clears a duplicate.

**Permissions** groups switches by risk. **Search & commands** has Remote control, Settings.

**Set up** has the address and QR; **Devices**, **Hold to disconnect all**.

Devices read [**Threads**](threads.md#find-a-thread) and run [Sparks](sparks.md); **Change settings** allows edits.

**Link a new folder or clone a repo** allows **New folder** and agents' clones.

Devices answer [cards](answer-remotely.md). On: [**Open**, **Share artifacts**](share-an-artifact.md). Off: [**See your other computers**](control-another-spark.md).

**Terminal sessions.** **Follow, type in and stop Terminal sessions** shows messages, steps, a message box and **Stop**. **Send now** stops the turn first. Messages aren't stored.

**Approve in Terminal sessions** adds **Deny** and **Allow**; Claude's dialog says so. Both off.

**Awake.** With Remote control on, work or a connected device keeps the Mac awake, except a closed lid on battery.

**Notifications.** On the Mac, turn on **Notify when a chat needs you**, then **Notify this device**. A tap opens the chat or card.

**Notify when a turn finishes or fails** (off) adds "Finished" or "Failed"; [meeting alerts](calendar.md) push too. Pushes name the chat, never a command, and skip seen chats and this device.

**Only notify my devices when I'm away from the Mac** (on) waits until you're idle 2 minutes or locked.

iPhone needs iOS 16.4+, Spark on the Home Screen and a passkey.

**Next:** [Answer an approval card](answer-approvals.md)
