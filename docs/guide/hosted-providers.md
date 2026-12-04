---
title: Add a provider key on a hosted Spark
nav: Hosted provider keys
section: Projects and shipping
type: how-to
order: 787
summary: As an admin of a hosted Spark, add, replace or remove the Claude and Z.ai keys its runs use.
---

About 1 minute. A hosted Spark, signed in as an admin.

## Add or replace a key

1. In the section list, select **AI providers**. Members see only **Runs**.
2. Select **Add key** on **Claude** or **Z.ai**. A Claude key is an Anthropic API key or a token from `claude setup-token`; a Z.ai key comes from the Z.ai console.
3. Paste it, then **Save key**. **Replace** swaps a saved key.

The row shows **Key set**, who set it and when. The key is stored encrypted on the server and never shown again.

## Remove a key

Select **Remove**, then **Remove** again. New runs and follow-ups on that provider are refused until a key is added.

## What a run gets

**New run** lists only providers with a key, and a run gets only its own provider's key. A Z.ai run starts in **Accept edits**: it changes files without asking, and other cards wait on the run.

**Next:** [Watch every run on Spark Run](spark-run.md)
