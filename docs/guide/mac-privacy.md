---
title: Mac privacy settings
section: Mac app
type: how-to
order: 980
summary: Manage heartbeat, file access and keychain prompts.
---

Review permissions on your Mac. About 2 minutes.

## Mac access

During setup or in **Settings → Assistant → Mac control**, allow Accessibility for [Guide me](guide-me.md). **See window** also needs Screen Recording. Spark checks access when you return from System Settings. Updates reuse existing grants while macOS recognizes the app.

## Anonymous heartbeat

1. Open **Settings → About → Help**.
2. Turn **Send anonymous heartbeat** off (on by default).

About 30 seconds after starting, then daily, the app sends this to the Spark Outpost team:

| Sent                                                  | Never sent                         |
| ----------------------------------------------------- | ---------------------------------- |
| A random install ID, stored as a hash                 | Chats, code, file or camp names    |
| App version, operating system, Intel or Apple silicon | Your name or keys                  |
| Stable, Beta or Dev build                             | Your IP address, not stored either |

Cloudflare receives it and adds the country. Spark in a browser sends nothing.

## Full Disk Access

Optional: it stops macOS asking once per protected folder Spark reads, such as `~/Library`, Desktop, Documents or Downloads.

1. Open **Settings → About → Help** and find **Full Disk Access**.
2. Select **Open System Settings**.
3. Under **Privacy & Security → Full Disk Access**, switch on **Spark Outpost**.

After setup, the Mac app also offers this in a small notice. **Remind me later** hides it for two hours; **Don't ask again** stops it for good. It goes away once access is on.

It doesn't replace Spark's [approvals](approvals.md).

## Keychain prompt

The first time Spark reads a key, macOS may ask whether Spark Outpost may use its keychain item.

Select **Always Allow** to remember your choice.

Spark keeps working meanwhile; after 10 seconds it stops waiting, and a test message says it's waiting for the keychain.

**Next:** [Lock Spark with the privacy screen](privacy-screen.md)
