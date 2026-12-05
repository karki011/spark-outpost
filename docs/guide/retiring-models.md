---
title: When a model retires
nav: Retiring models
section: Connections
type: how-to
order: 866
summary: See where effort levels, default effort, the Legacy tag and retirement dates come from, and move every saved pick of a retiring model to its successor at once.
---

You'll move your saved model picks off a model the vendor is retiring. About 1 minute.

## Where the facts come from

A model's effort levels and default effort come from the agent when it reports them, and from Spark's model card otherwise. A model neither knows offers every level. When both give a retirement date, the earlier one counts.

A chat with no effort of its own starts at its model's default effort. A provider **Effort** you changed from **Medium** wins on every model that offers it.

If your effort isn't offered by the model you pick, its default effort is used and one line says so.

A model the agent calls legacy is listed last, tagged **Legacy**, and is never suggested as a default or for delegated work.

When Codex lists fewer models than Spark knows, the **Models** tab names your Codex version: `codex update` may add models.

A model you added under **No card yet** leaves that list by itself once Spark has a card for it.

## Switch saved picks

Saved picks are the provider's default model, models for delegated work, a Spark's model, meeting notes and Ask Spark. Spark never changes them for you.

1. Open **Settings → Health**, or the provider on the **Models** tab. A line such as "3 settings use GPT-5.6 Sol, retiring Dec 23" lists them.
2. Select **Switch to …** to move every one to the successor in one step. It works on the Mac only.

With no successor, pick another model on the **Models** tab.

**Next:** [Choose models for delegated work](delegated-work-models.md)
