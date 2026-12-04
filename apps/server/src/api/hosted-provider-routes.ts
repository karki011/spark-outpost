import { Router, type Response } from 'express';
import {
  hostedProviderIdSchema,
  hostedProviderKeyRequestSchema,
  type HostedProviderId,
  type HostedProviders,
} from '@spark-outpost/contracts';
import type { Db } from '../persistence/db.ts';
import type { SecretStore } from '../setup/secrets.ts';
import { HostedRunForbiddenError, actsAsAdmin, runActor } from '../hosted/run-access.ts';
import { providerStatuses, removeProviderKey, setProviderKey } from '../hosted/providers.ts';
import { SparkRunNotFoundError } from '../spark-run/listed-chat.ts';
import { parseBody } from './validation.ts';

export interface HostedProviderRouteDeps {
  db: Db;
  workspaceId: string;
  hostedMode: boolean;
  secrets: Pick<SecretStore, 'get' | 'set' | 'delete'>;
}

const ADMINS_ONLY = 'Only an admin can manage AI providers.';

function providerOf(value: string | undefined): HostedProviderId {
  const parsed = hostedProviderIdSchema.safeParse(value);
  if (!parsed.success) throw new SparkRunNotFoundError('No such provider.');
  return parsed.data;
}

export function hostedProviderRoutes(deps: HostedProviderRouteDeps): Router {
  const router = Router();
  const { db, workspaceId, secrets } = deps;
  const adminOf = (res: Response) => {
    res.set('Cache-Control', 'no-store');
    const actor = runActor(res, deps.hostedMode);
    if (!actsAsAdmin(actor)) throw new HostedRunForbiddenError(ADMINS_ONLY);
    return actor;
  };
  const list = async (): Promise<HostedProviders> => ({
    providers: await providerStatuses(db, workspaceId, secrets),
  });

  router.get('/spark-run/providers', async (_req, res) => {
    adminOf(res);
    res.json(await list());
  });

  router.put('/spark-run/providers/:provider/key', async (req, res) => {
    const actor = adminOf(res);
    const provider = providerOf(req.params.provider);
    const { key } = parseBody(hostedProviderKeyRequestSchema, req);
    await setProviderKey(db, workspaceId, secrets, actor, provider, key);
    res.json(await list());
  });

  router.delete('/spark-run/providers/:provider/key', async (req, res) => {
    const actor = adminOf(res);
    const provider = providerOf(req.params.provider);
    await removeProviderKey(db, workspaceId, secrets, actor, provider);
    res.json(await list());
  });

  return router;
}
