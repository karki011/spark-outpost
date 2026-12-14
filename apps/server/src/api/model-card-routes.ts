import { Router } from 'express';
import {
  addedModelUpdateSchema,
  delegationTierUpdateSchema,
  providerIdSchema,
  switchPicksRequestSchema,
} from '@spark-outpost/contracts';
import { providerDelegation } from '../delegation-tiers/slots.ts';
import type { AgentRuntime } from '../agents/acp/spark-tools.ts';
import { cardFor } from '../model-cards/cards.ts';
import { installedCli } from '../agents/acp/installed-cli.ts';
import { loadModelCards, type CliReader } from '../model-cards/load.ts';
import { SwitchRefusedError, switchPicks } from '../model-cards/retiring-picks.ts';
import { saveAddedModel } from '../persistence/added-models.ts';
import { followLeaderSettingsIn } from '../persistence/camp-leader.ts';
import { getCapabilities } from '../persistence/chat-settings.ts';
import { withTransaction, type Db } from '../persistence/db.ts';
import { followTeammateSettingsIn } from '../persistence/teammate-chats.ts';
import { getTeammate } from '../persistence/teammates.ts';
import { recordRemoteAudit } from '../remote/store.ts';
import { setTierChoice } from '../persistence/delegation-tiers.ts';
import { BadRequestError, parseBody } from './validation.ts';

export interface ModelCardRouteDeps {
  db: Db;
  workspaceId: string;
  agentRuntime?: AgentRuntime | undefined;
  readCli?: CliReader | undefined;
}

export function modelCardRoutes(deps: ModelCardRouteDeps): Router {
  const { db, workspaceId } = deps;
  const readCli = deps.readCli ?? (deps.agentRuntime === 'acp' ? installedCli : undefined);
  const cards = () => loadModelCards(db, workspaceId, new Date(), readCli);
  const router = Router();

  router.get('/model-cards', async (_req, res) => {
    res.json(await cards());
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
    res.json(await cards());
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
    res.json(await cards());
  });

  router.post('/model-cards/:provider/switch-picks', async (req, res) => {
    const provider = providerIdSchema.safeParse(req.params.provider);
    if (!provider.success) throw new BadRequestError('Unknown provider.');
    const { from, to } = parseBody(switchPicksRequestSchema, req);
    await withTransaction(db, async (client) => {
      const switched = await switchPicks(client, workspaceId, provider.data, from, to, new Date());
      for (const id of switched.sparks) {
        const teammate = await getTeammate(client, workspaceId, id);
        await followTeammateSettingsIn(client, workspaceId, teammate);
        await followLeaderSettingsIn(client, workspaceId, teammate);
      }
      await recordRemoteAudit(client, workspaceId, {
        action: 'models_switched',
        detail: { provider: provider.data, from, to, ...switched, sparks: switched.sparks.length },
      });
    }).catch((error: unknown) => {
      if (error instanceof SwitchRefusedError) throw new BadRequestError(error.message);
      throw error;
    });
    res.json(await cards());
  });

  return router;
}
