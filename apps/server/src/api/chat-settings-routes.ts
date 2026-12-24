import { chooseCostHandoff, costHandoff } from '../compaction/cost-handoff.ts';
import { Router } from 'express';
import { ProviderError } from '../providers/provider.ts';
import {
  costHandoffChoiceSchema,
  dismissCampOfferRequestSchema,
  providerIdSchema,
  updateChatSettingsRequestSchema,
  type ProviderId,
} from '@spark-outpost/contracts';
import { conversationProjectIds } from '../agent-config/store.ts';
import { withTransaction, type Db, type DbClient } from '../persistence/db.ts';
import { createConversation } from '../persistence/conversations.ts';
import {
  draftChatSettings,
  getCapabilities,
  resolveChatSettings,
  saveCapabilities,
  updateChatSettings,
  type CapabilitySnapshot,
} from '../persistence/chat-settings.ts';
import { activeConnection } from '../persistence/setup.ts';
import { setConversationProjects } from '../persistence/conversation-projects.ts';
import {
  dismissCampMoveOffer,
  firstCamp,
  releaseLeftCamps,
  settleCampMove,
} from '../persistence/camp-moves.ts';
import {
  SESSION_CLOSE_REASONS,
  closeConversationSessions,
} from '../persistence/provider-sessions.ts';
import { requestModeChange } from '../persistence/requested-modes.ts';
import { BadRequestError, paramId, parseBody } from './validation.ts';

export interface ChatSettingsDeps {
  db: Db;
  workspaceId: string;
  probeCapabilities: (provider: ProviderId) => Promise<CapabilitySnapshot>;
}

interface SessionShape {
  settings: string;
  repos: string;
}

async function sessionShape(client: DbClient, id: string): Promise<SessionShape> {
  const settings = await resolveChatSettings(client, id);
  const projectIds = await conversationProjectIds(client, id);
  return {
    settings: JSON.stringify({
      ...settings,
      level: null,
      agentMode: null,
      options: null,
      permission: settings.permission,
    }),
    repos: projectIds.join(),
  };
}

function changeReason(before: SessionShape, after: SessionShape): string | null {
  if (before.repos !== after.repos) return SESSION_CLOSE_REASONS.repos;
  return before.settings === after.settings ? null : SESSION_CLOSE_REASONS.settings;
}

export function chatSettingsRoutes({ db, workspaceId, probeCapabilities }: ChatSettingsDeps) {
  const router = Router();
  const probing = new Map<string, Promise<void>>();
  const probedForModes = new Set<string>();

  router.patch('/conversations/:id/settings', async (req, res) => {
    const { projectIds, move, ...update } = parseBody(updateChatSettingsRequestSchema, req);
    const id = paramId(req);
    const settings = await withTransaction(db, async (client) => {
      await createConversation(client, workspaceId, id);
      const before = await sessionShape(client, id);
      if (projectIds !== undefined) {
        const from = move ? await firstCamp(client, id) : null;
        await setConversationProjects(client, workspaceId, id, projectIds);
        if (move) await settleCampMove(client, id, from, move);
        else await releaseLeftCamps(client, id);
      }
      const saved =
        Object.keys(update).length === 0
          ? await resolveChatSettings(client, id)
          : await updateChatSettings(client, id, update, { checkModel: true });
      const reason = changeReason(before, await sessionShape(client, id));
      if (reason) await closeConversationSessions(client, workspaceId, id, reason);
      if (update.agentMode && saved.provider && saved.agentMode) {
        await requestModeChange(client, id, saved.provider, saved.agentMode);
      }
      return saved;
    });
    res.json(settings);
  });

  router.get('/conversations/:id/cost-handoff', async (req, res) => {
    res.json(await costHandoff(db, workspaceId, paramId(req)));
  });

  router.post('/conversations/:id/cost-handoff', async (req, res) => {
    const choice = parseBody(costHandoffChoiceSchema, req);
    const result = await chooseCostHandoff(db, workspaceId, paramId(req), choice);
    if (!result) throw new BadRequestError('That suggestion is gone.');
    res.json(result);
  });

  router.post('/conversations/:id/camp-offer/dismiss', async (req, res) => {
    const { runId } = parseBody(dismissCampOfferRequestSchema, req);
    if (!(await dismissCampMoveOffer(db, workspaceId, paramId(req), runId))) {
      throw new BadRequestError('That suggestion is gone.');
    }
    res.status(204).end();
  });

  router.get('/chat-settings/defaults', async (_req, res) => {
    res.json(await draftChatSettings(db, workspaceId));
  });

  router.get('/providers/:provider/capabilities', async (req, res) => {
    const parsed = providerIdSchema.safeParse(req.params.provider);
    if (!parsed.success) throw new BadRequestError('Unknown provider.');
    const provider = parsed.data;
    if (!(await activeConnection(db, workspaceId, provider))) {
      throw new BadRequestError('Connect this provider first.');
    }
    const cached = await getCapabilities(db, workspaceId, provider);
    const lacksModes =
      cached !== null && cached.modes.length === 0 && !probedForModes.has(provider);
    if (cached && req.query.refresh !== '1' && !lacksModes) {
      res.json(cached);
      return;
    }
    probedForModes.add(provider);
    let pending = probing.get(provider);
    if (!pending) {
      pending = probeCapabilities(provider)
        .then((snapshot) => saveCapabilities(db, workspaceId, snapshot))
        .finally(() => probing.delete(provider));
      probing.set(provider, pending);
    }
    try {
      await pending;
    } catch (error) {
      if (!lacksModes) {
        if (!(error instanceof ProviderError)) throw error;
        console.error(error);
        res.status(502).json({ error: error.message });
        return;
      }
    }
    res.json(await getCapabilities(db, workspaceId, provider));
  });

  return router;
}
