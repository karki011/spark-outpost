import { Router } from 'express';
import { presenceRequestSchema } from '@spark-outpost/contracts';
import { parseBody } from '../api/validation.ts';
import type { ClientFocus } from './client-focus.ts';
import { presenceClientOf } from './principal.ts';

export interface PresenceRouteDeps {
  focus?: Pick<ClientFocus, 'set'>;
}

export function presenceRoutes(deps: PresenceRouteDeps): Router {
  const router = Router();

  router.post('/presence', (req, res) => {
    const { focused, clientId } = parseBody(presenceRequestSchema, req);
    deps.focus?.set(presenceClientOf(res, clientId), focused);
    res.status(204).end();
  });

  return router;
}
