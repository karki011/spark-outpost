---
title: Control another computer's Spark
nav: Another computer's Spark
section: Other devices
type: how-to
order: 1030
summary: Add another computer's Spark Outpost and open it inside this one.
---

Open another computer's Spark from this one. About 5 minutes. Needs Tailscale or a custom domain.

On the other computer:

1. Open **Remote control** and [turn it on](use-your-phone.md).
2. On **Devices**, select **Pair a device**, then **Copy pairing link**.

On this computer:

3. Open **Remote control → Other computers** and select **Add a computer**.
4. Paste the link into **Pairing link or address** and add a **Name**. No code to type.
5. Its Spark opens in the main window, under a **Remote control** strip.

On the other computer:

6. On any screen, check the codes match, then **Confirm**.

**Computers** tops the left bar: each Spark's status and waiting requests; choose one. A paired phone gets links: [**See your other computers**](use-your-phone.md).

| Fact                    | Detail                                                                                               |
| ----------------------- | ---------------------------------------------------------------------------------------------------- |
| The strip               | The computer's name switches computers; **Open in new window**; a window has **Show in main window** |
| Where work runs         | On the other computer: its folders, AI sign-ins and rules                                            |
| This computer may do    | What any [paired device](answer-remotely.md) may                                                     |
| Sign-in                 | In this computer's keychain only                                                                     |
| Agents here             | Can't see or use it                                                                                  |
| Status and counts       | Each minute; **Waiting for sign-in** or **Waiting for confirmation** while connecting                |
| **Actions**             | **Open in new window**, **Rename**, **Change icon…** (icons stay here)                               |
| Asleep or off           | **Try again** on its page                                                                            |
| Cloudflare sign-in page | Only the emailed code works; other buttons are hidden                                                |
| Not available           | Downloads, notifications, adding a Spark from a paired device                                        |

**Custom domain.** Without Tailscale, choose **Custom domain**: [use Cloudflare](reach-with-cloudflare.md), or type your **Domain** and point your proxy at **Forward requests to**.

Spark can't check a custom domain is private: adding one needs **I trust this address** and shows **Custom domain**.

**Remove…** deletes the saved sign-in and asks the other computer to end this one's access. If it's offline, **Revoke** it there.

Never type a password or key there.

**Next:** [Control Spark from another device](use-your-phone.md)
