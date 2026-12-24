import { Router } from 'express';
import {
  asideRequestSchema,
  pastedSecretKinds,
  polishRequestSchema,
} from '@spark-outpost/contracts';
import { ProviderError } from '../providers/provider.ts';
import { parseBody } from '../api/validation.ts';
import type { Polisher } from './polisher.ts';

export interface PolishRouteDeps {
  polisher: Polisher;
}

export function polishRoutes({ polisher }: PolishRouteDeps): Router {
  const router = Router();
  router.post('/composer/polish', async (req, res) => {
    const request = parseBody(polishRequestSchema, req);
    if (pastedSecretKinds(request.draft).length > 0) {
      res.status(400).json({ error: "The draft holds a secret, so Polish won't send it." });
      return;
    }
    const gone = new AbortController();
    res.once('close', () => {
      if (!res.writableFinished) gone.abort();
    });
    try {
      res.json(await polisher.polish(request, gone.signal));
    } catch (error) {
      if (gone.signal.aborted) return;
      const message = error instanceof ProviderError ? error.message : 'Polish failed.';
      res.status(502).json({ error: message });
    }
  });
  router.post('/composer/aside', async (req, res) => {
    const request = parseBody(asideRequestSchema, req);
    if (
      [
        request.question,
        ...request.history.map((m) => m.content),
        ...request.context.map((m) => m.content),
      ].some((text) => pastedSecretKinds(text).length)
    ) {
      res
        .status(400)
        .json({ error: 'Possible secret in the question or recent chat. Nothing was sent.' });
      return;
    }
    const gone = new AbortController();
    res.once('close', () => {
      if (!res.writableFinished) gone.abort();
    });
    try {
      res.json({ text: await polisher.aside(request, gone.signal) });
    } catch {
      if (!gone.signal.aborted)
        res
          .status(502)
          .json({ error: 'Could not get an answer. Check your provider and try again.' });
    }
  });
  return router;
}
