import { Router, type Response } from 'express';
import {
  assistantHistoryQuerySchema,
  assistantIdentityPatchSchema,
  assistantSettingsSchema,
  homeHandoffRequestSchema,
  pilotRequestSchema,
  type IslandRequests,
} from '@spark-outpost/contracts';
import { AssistantUnavailableError, ensureAssistantChat } from '../companion/assistant.ts';
import { endPilotSession } from '../companion/pilot-session.ts';
import { startPilot } from '../companion/pilot.ts';
import { listAssistantEvents } from '../companion/assistant-events.ts';
import { listAssistantHistory } from '../companion/assistant-history.ts';
import {
  AssistantSettingsError,
  assistantView,
  clearAssistantHistory,
  saveAssistantSettings,
  startAssistantTopic,
} from '../companion/assistant-settings.ts';
import { AssistantNameTakenError, saveAssistantIdentity } from '../companion/assistant-identity.ts';
import { handFromHome, HomeHandoffError } from '../companion/home-handoff.ts';
import { chatUpdate } from '../companion/chat-update.ts';
import { claimIslandRequest, listIslandRequests } from '../companion/island-requests.ts';
import { chatFileView } from '../companion/file-view.ts';
import { withTransaction, type Db } from '../persistence/db.ts';
import type { SecretStore } from '../setup/secrets.ts';
import type { ApiEndpoints } from '../setup/verify.ts';
import { BadRequestError, paramId, parseBody, parseQuery } from './validation.ts';

export interface CompanionRouteDeps {
  db: Db;
  workspaceId: string;
  secrets: SecretStore;
  endpoints: ApiEndpoints;
  chatFolders?: string | undefined;
  fixedRunProvider?: string | undefined;
  pilotMac?: boolean;
}

export function companionRoutes(deps: CompanionRouteDeps): Router {
  const router = Router();
  const jev = {
    db: deps.db,
    secrets: deps.secrets,
    fetch: deps.endpoints.fetch,
    baseUrl: deps.endpoints.typesafeBaseUrl,
  };

  router.post('/conversations/:id/update', async (req, res) => {
    const update = await chatUpdate(
      { db: deps.db, workspaceId: deps.workspaceId, jev },
      paramId(req),
    );
    if (!update) {
      res.status(404).json({ error: 'Conversation not found.' });
      return;
    }
    res.json(update);
  });

  router.get('/conversations/:id/file-view', async (req, res) => {
    res.json(await chatFileView(deps.db, deps.workspaceId, paramId(req)));
  });

  const answer = async (res: Response, work: () => Promise<unknown>) => {
    try {
      res.json(await work());
    } catch (error) {
      const unavailable =
        error instanceof AssistantUnavailableError ||
        error instanceof AssistantSettingsError ||
        error instanceof AssistantNameTakenError;
      if (!unavailable) throw error;
      res.status(409).json({ error: error.message });
    }
  };

  router.post('/spark-assistant', async (_req, res) => {
    await answer(res, async () => ({
      conversationId: await ensureAssistantChat(deps.db, deps.workspaceId),
    }));
  });

  router.delete('/spark-assistant/pilot/:id', async (req, res) => {
    await answer(res, () => endPilotSession(deps.db, deps.workspaceId, paramId(req)));
  });

  router.post('/spark-assistant/pilot', async (req, res) => {
    const input = parseBody(pilotRequestSchema, req);
    const cancel = new AbortController();
    res.once('close', () => cancel.abort());
    await answer(res, () => startPilot({ ...deps, jev }, input, cancel.signal));
  });

  router.get('/spark-assistant/settings', async (_req, res) => {
    await answer(res, () => assistantView(deps.db, deps.workspaceId));
  });

  router.put('/spark-assistant/settings', async (req, res) => {
    const settings = parseBody(assistantSettingsSchema, req);
    await answer(res, () =>
      withTransaction(deps.db, (client) =>
        saveAssistantSettings(client, deps.workspaceId, settings),
      ),
    );
  });

  router.put('/spark-assistant/identity', async (req, res) => {
    const result = assistantIdentityPatchSchema.safeParse(req.body);
    if (!result.success) {
      throw new BadRequestError(result.error.issues[0]?.message ?? 'Check the name and face.');
    }
    await answer(res, () =>
      withTransaction(deps.db, async (client) => {
        await saveAssistantIdentity(client, deps.workspaceId, result.data);
        return assistantView(client, deps.workspaceId);
      }),
    );
  });

  router.post('/spark-assistant/clear', async (_req, res) => {
    await answer(res, () =>
      withTransaction(deps.db, (client) => clearAssistantHistory(client, deps.workspaceId)),
    );
  });

  router.post('/spark-assistant/topic', async (_req, res) => {
    await answer(res, () =>
      withTransaction(deps.db, (client) => startAssistantTopic(client, deps.workspaceId)),
    );
  });

  router.post('/spark-assistant/handoff', async (req, res) => {
    const input = parseBody(homeHandoffRequestSchema, req);
    try {
      res.json(await handFromHome(deps, input));
    } catch (error) {
      if (!(error instanceof HomeHandoffError)) throw error;
      res.status(error.status).json({ error: error.message });
    }
  });

  router.get('/spark-assistant/history', async (req, res) => {
    const query = parseQuery(assistantHistoryQuerySchema, req);
    res.json(await listAssistantHistory(deps.db, deps.workspaceId, query));
  });

  router.get('/island/requests', async (_req, res) => {
    const requests = await listIslandRequests(deps.db, deps.workspaceId);
    res.json({ requests } satisfies IslandRequests);
  });

  router.post('/island/requests/:id/claim', async (req, res) => {
    const claimed = await claimIslandRequest(deps.db, deps.workspaceId, paramId(req));
    if (!claimed) {
      res.status(409).json({ error: 'That request was already handled.' });
      return;
    }
    res.json(claimed);
  });

  router.get('/spark-assistant/events', async (_req, res) => {
    res.json({ events: await listAssistantEvents(deps.db, deps.workspaceId) });
  });

  return router;
}
