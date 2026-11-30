import { Router } from 'express';
import {
  addedModelUpdateSchema,
  delegationTierUpdateSchema,
  providerIdSchema,
  switchPicksRequestSchema,
} from '@spark-outpost/contracts';
import { providerDelegation } from '../delegation-tiers/slots.ts';
import { cardFor } from '../model-cards/cards.ts';
import { loadModelCards } from '../model-cards/load.ts';
import { SwitchRefusedError, switchPicks } from '../model-cards/retiring-picks.ts';
import { saveAddedModel } from '../persistence/added-models.ts';
import { getCapabilities } from '../persistence/chat-settings.ts';
import { withTransaction, type Db } from '../persistence/db.ts';
import { followTeammateSettings } from '../persistence/teammate-chats.ts';
import { getTeammate } from '../persistence/teammates.ts';
import { recordRemoteAudit } from '../remote/store.ts';
import { setTierChoice } from '../persistence/delegation-tiers.ts';
import { BadRequestError, parseBody } from './validation.ts';

export interface ModelCardRouteDeps {
  db: Db;
  workspaceId: string;
}

export function modelCardRoutes({ db, workspaceId }: ModelCardRouteDeps): Router {
  const router = Router();

  router.get('/model-cards', async (_req, res) => {
    res.json(await loadModelCards(db, workspaceId, new Date()));
  });

  router.put('/delegation-tiers/:provider', async (req, res) => {
    const provider = providerIdSchema.safeParse(req.params.provider);
    if (!provider.success) throw new BadRequestError('Unknown provider.');
    const { tier, model } = parseBody(delegationTierUpdateSchema, req);
    if (model !== null) {
      const capabilities = await getCapabilities(db, workspaceId, provider.data);
      const models = capabilities?.models ?? [];
      const { options } = providerDelegation(provider.data, models, {}, new Date());
      if (!options.some((option) => option.id === model)) {
        throw new BadRequestError('That model can’t be used for delegated work.');
      }
    }
    await setTierChoice(db, workspaceId, provider.data, tier, model);
    res.json(await loadModelCards(db, workspaceId, new Date()));
  });

  router.put('/model-cards/:provider/added', async (req, res) => {
    const provider = providerIdSchema.safeParse(req.params.provider);
    if (!provider.success) throw new BadRequestError('Unknown provider.');
    const { model, tier, note } = parseBody(addedModelUpdateSchema, req);
    if (tier !== null) {
      const capabilities = await getCapabilities(db, workspaceId, provider.data);
      const offered = capabilities?.models.find((entry) => entry.id === model);
      if (!offered) throw new BadRequestError('This agent doesn’t offer that model.');
      if (cardFor(offered, provider.data)) {
        throw new BadRequestError('Spark already knows that model.');
      }
    }
    const added = tier === null ? null : { tier, note };
    await saveAddedModel(db, workspaceId, provider.data, model, added);
    res.json(await loadModelCards(db, workspaceId, new Date()));
  });

  router.post('/model-cards/:provider/switch-picks', async (req, res) => {
    const provider = providerIdSchema.safeParse(req.params.provider);
    if (!provider.success) throw new BadRequestError('Unknown provider.');
    const { from, to } = parseBody(switchPicksRequestSchema, req);
    const switched = await withTransaction(db, (client) =>
      switchPicks(client, workspaceId, provider.data, from, to, new Date()),
    ).catch((error: unknown) => {
      if (error instanceof SwitchRefusedError) throw new BadRequestError(error.message);
      throw error;
    });
    await recordRemoteAudit(db, workspaceId, {
      action: 'models_switched',
      detail: {
        provider: provider.data,
        from,
        to,
        ...switched,
        sparks: switched.sparks.length,
      },
    });
    for (const id of switched.sparks) {
      await getTeammate(db, workspaceId, id)
        .then((teammate) => followTeammateSettings(db, workspaceId, teammate, { model: to }))
        .catch((error: unknown) => {
          console.warn(`Couldn't move the chats of Spark ${id} to ${to}`, error);
        });
    }
    res.json(await loadModelCards(db, workspaceId, new Date()));
  });

  return router;
}
