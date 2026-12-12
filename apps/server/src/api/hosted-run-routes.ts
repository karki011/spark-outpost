import { Router, type Response } from 'express';
import {
  hostedCardAnswerSchema,
  hostedFollowUpRequestSchema,
  hostedPublishRequestSchema,
  startHostedRunRequestSchema,
  type NewRunOptions,
  type StartHostedRunResponse,
} from '@spark-outpost/contracts';
import {
  HostedRunConflictError,
  HostedRunForbiddenError,
  HostedRunUnavailableError,
  chatAccess,
  chatToActOn,
  runActor,
} from '../hosted/run-access.ts';
import { answerHostedCard, stopHostedRun } from '../hosted/run-actions.ts';
import { CallbackAddressError } from '../hosted/agent-runs/callback-address.ts';
import { HostedBranchError, HostedCloneError } from '../hosted/repo-projects.ts';
import { changePublishChoice } from '../hosted/publish/publish-choice.ts';
import {
  agentChoices,
  sendHostedMessage,
  startHostedRun,
  startUnavailable,
  type HostedRunDeps,
} from '../hosted/run-start.ts';
import { hostedRunView } from '../hosted/run-view.ts';
import { paramId, parseBody } from './validation.ts';

export function hostedRunErrorStatus(error: unknown): { status: number; message: string } | null {
  if (error instanceof HostedRunForbiddenError) return { status: 403, message: error.message };
  if (error instanceof HostedRunConflictError) return { status: 409, message: error.message };
  if (error instanceof HostedRunUnavailableError) return { status: 503, message: error.message };
  if (error instanceof HostedCloneError) return { status: 502, message: error.message };
  if (error instanceof HostedBranchError) return { status: 400, message: error.message };
  if (error instanceof CallbackAddressError) return { status: 400, message: error.message };
  return null;
}

export function hostedRunRoutes(deps: HostedRunDeps): Router {
  const router = Router();
  const { db, workspaceId } = deps;
  const actorOf = (res: Response) => runActor(res, deps.hostedMode);

  router.get('/spark-run/new-run', async (_req, res) => {
    const reason = await startUnavailable(deps);
    const options: NewRunOptions = {
      canStart: reason === null,
      reason,
      repositories: deps.settings.repositories.map(({ id, name }) => ({ id, name })),
      agents: reason === null ? await agentChoices(deps) : [],
    };
    res.json(options);
  });

  router.post('/spark-run/new-run', async (req, res) => {
    const request = parseBody(startHostedRunRequestSchema, req);
    const id = await startHostedRun(deps, actorOf(res), request);
    const body: StartHostedRunResponse = { id };
    res.status(201).json(body);
  });

  router.get('/spark-run/chats/:id/view', async (req, res) => {
    const chat = await chatAccess(db, workspaceId, paramId(req), actorOf(res));
    res.json(await hostedRunView(db, chat));
  });

  router.post('/spark-run/chats/:id/messages', async (req, res) => {
    const { messageId, text } = parseBody(hostedFollowUpRequestSchema, req);
    const actor = actorOf(res);
    const chat = await chatToActOn(db, workspaceId, paramId(req), actor);
    await sendHostedMessage(deps, actor, chat.id, messageId, text);
    res.status(201).json(await hostedRunView(db, chat));
  });

  router.post('/spark-run/chats/:id/stop', async (req, res) => {
    const actor = actorOf(res);
    const chat = await chatToActOn(db, workspaceId, paramId(req), actor);
    const outcome = await stopHostedRun(db, chat, actor);
    res.status(outcome === 'stopping' ? 202 : 200).json(await hostedRunView(db, chat));
  });

  router.post('/spark-run/chats/:id/cards/:cardId', async (req, res) => {
    const answer = parseBody(hostedCardAnswerSchema, req);
    const actor = actorOf(res);
    const chat = await chatToActOn(db, workspaceId, paramId(req), actor);
    await answerHostedCard(db, workspaceId, chat, actor, paramId(req, 'cardId'), answer);
    res.json(await hostedRunView(db, chat));
  });

  router.post('/spark-run/chats/:id/publish', async (req, res) => {
    const { publish } = parseBody(hostedPublishRequestSchema, req);
    const actor = actorOf(res);
    const chat = await chatToActOn(db, workspaceId, paramId(req), actor);
    await changePublishChoice(db, chat, actor, publish);
    res.json(await hostedRunView(db, chat));
  });

  return router;
}
