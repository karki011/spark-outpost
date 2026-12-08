---
title: Share an artifact
section: Approve and review
type: how-to
order: 340
summary: Send a page an agent made as a link anyone can open in a browser, with an optional passcode, and stop sharing it.
---

Give someone a page an agent made. About 1 minute.

1. Open the artifact from its chat card, in the Work panel.
2. Pick the version in the version menu, then select **Share…**.
3. Turn on **Require a passcode** if the page is private. Spark makes the code.
4. With [your own Cloudflare account](connect-cloudflare.md), pick **Link ends after**, up to 7 days. Spark's shared service gives 1 day.
5. Select **Create link**. Spark copies the link; select **Copy code** if there is one, and send the code separately.
6. Select **Done**. The button now reads **Shared**.

The passcode shows only there; Spark doesn't keep it. Five wrong codes lock the link for that visitor for 15 minutes.

## Stop sharing

1. Select **Shared**, then **Stop sharing**. The page is gone for everyone at once.

If Spark can't remove the page, it says why.

Deleting the chat or artifact takes its pages down too, retried hourly.

## What leaves your computer

| Sent to the share service                        | Never sent                        |
| ------------------------------------------------ | --------------------------------- |
| The version you picked, as stored, and its title | Your chats, other versions, files |
| The passcode, if any, and your theme's colours   | Your sign-ins and other keys      |
| Your upload key, to your own service             |                                   |

A page that holds a secret value isn't shared. An SVG is sent as an image, so its scripts don't run. Markdown artifacts can't be shared.

Each version gets one link; to change it, stop, then share again. Ask Spark never shares. [Paired devices](use-your-phone.md) need **Open artifacts** and **Share artifacts**.

## Ask an agent to share

Ask in your own message. The agent replies with the link and any passcode. Both stay in the chat and reach your provider. Unasked, it waits on a card.

**Shared from** names where the page goes. With no service, **Share…** offers **Connect Cloudflare** on the Mac only.

**Next:** [Review, keep or revert changes](review-changes.md)
