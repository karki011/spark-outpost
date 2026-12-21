import { setTimeout as wait } from 'node:timers/promises';
import { relayWorkerMessage } from '../workflow/queue-drain.ts';
import { z } from 'zod';
import { queueWorkerMessage, workerReceipt } from '../persistence/worker-messages.ts';
import { Router } from 'express';
import { firstGenerationId, isTerminalRunStatus } from '@spark-outpost/contracts';
import { turnSecretValues } from '../approvals/secret-send.ts';
import { readTaskOutput } from '../background-tasks/output-reader.ts';
import {
  requestTaskStop,
  runBackgroundTask,
  taskOutputFile,
} from '../persistence/background-tasks.ts';
import { conversationWorkRoots } from '../persistence/conversation-projects.ts';
import type { Db } from '../persistence/db.ts';
import { getRun } from '../persistence/runs.ts';
import { runSubagents } from '../persistence/subagents.ts';
import { subagentStopId } from '../agents/acp/v2/task-ids.ts';
import { BadRequestError, paramId, parseBody } from './validation.ts';

interface BackgroundTaskRouteDeps {
  db: Db;
}

const SECRETS_KEPT_MS = 30_000;
const TASK_ID = /^[A-Za-z0-9_-]{1,200}$/;
const SUBAGENT_ID_MAX = 120;

function taskIdOf(value: unknown): string {
  if (typeof value !== 'string' || !TASK_ID.test(value)) {
    throw new BadRequestError('Name the background task by its id.');
  }
  return value;
}

function subagentIdOf(value: unknown): string {
  if (typeof value !== 'string' || value === '' || value.length > SUBAGENT_ID_MAX) {
    throw new BadRequestError('Name the sub-agent by its id.');
  }
  return value;
}

export function backgroundTaskRoutes({ db }: BackgroundTaskRouteDeps): Router {
  const router = Router();
  const secrets = new Map<string, { values: Promise<string[]>; at: number }>();

  const secretValues = (conversationId: string): Promise<string[]> => {
    const kept = secrets.get(conversationId);
    if (kept && Date.now() - kept.at < SECRETS_KEPT_MS) return kept.values;
    const values = conversationWorkRoots(db, conversationId).then(turnSecretValues);
    secrets.set(conversationId, { values, at: Date.now() });
    values.catch(() => secrets.delete(conversationId));
    return values;
  };

  router.get('/runs/:id/background-tasks/:taskId/output', async (req, res) => {
    const runId = paramId(req);
    const taskId = taskIdOf(req.params.taskId);
    const run = await getRun(db, runId);
    const task = run ? await runBackgroundTask(db, runId, taskId) : null;
    const path = task ? await taskOutputFile(db, runId, taskId) : null;
    const output =
      run && path
        ? await readTaskOutput(path, taskId, await secretValues(run.conversationId))
        : null;
    if (!output) {
      res.status(404).json({ error: 'No output for this task.' });
      return;
    }
    res.json(output);
  });

  router.post('/runs/:id/background-tasks/:taskId/stop', async (req, res) => {
    const runId = paramId(req);
    const taskId = taskIdOf(req.params.taskId);
    const run = await getRun(db, runId);
    const task = run ? await runBackgroundTask(db, runId, taskId) : null;
    if (!run || !task) {
      res.status(404).json({ error: 'Background task not found.' });
      return;
    }
    const stoppable = task.state === 'running' && task.canStop && !isTerminalRunStatus(run.status);
    if (!stoppable || !(await requestTaskStop(db, runId, taskId))) {
      res.status(409).json({ error: "This task can't be stopped now." });
      return;
    }
    res.status(202).json({ requested: true });
  });

  router.post('/runs/:id/subagents/:subagentId/stop', async (req, res) => {
    const runId = paramId(req);
    const subagentId = subagentIdOf(req.params.subagentId);
    const run = await getRun(db, runId);
    const row = run
      ? (await runSubagents(db, runId)).find((agent) => agent.id === subagentId)
      : null;
    if (!run || !row) {
      res.status(404).json({ error: 'Sub-agent not found.' });
      return;
    }
    const stoppable =
      row.state === 'working' && row.canStop === true && !isTerminalRunStatus(run.status);
    if (
      !stoppable ||
      !(await requestTaskStop(db, runId, subagentStopId(firstGenerationId(subagentId))))
    ) {
      res.status(409).json({ error: "This sub-agent can't be stopped now." });
      return;
    }
    res.status(202).json({ requested: true });
  });

  router.post('/runs/:id/subagents/:subagentId/messages', async (req, res) => {
    const runId = paramId(req);
    const childId = subagentIdOf(req.params.subagentId);
    const { id, text } = parseBody(
      z.object({ id: z.uuid(), text: z.string().trim().min(1).max(16000) }),
      req,
    );
    const row = (await runSubagents(db, runId)).find((a) => a.id === childId);
    const run = await getRun(db, runId);
    if (run?.provider === 'codex' && row?.state === 'working') {
      const agentId = firstGenerationId(childId);
      if (
        z.uuid().safeParse(agentId).success &&
        (await relayWorkerMessage(db, run.conversationId, runId, id, agentId, text))
      ) {
        res.json({ accepted: true, route: 'relay' });
        return;
      }
    }
    if (
      run?.provider !== 'claude' ||
      row?.state !== 'working' ||
      !(await queueWorkerMessage(db, runId, { id, childId, text }))
    ) {
      res.status(409).json({ error: 'Agent unavailable or a message is already pending.' });
      return;
    }
    const started = Date.now();
    try {
      for (;;) {
        await wait(300);
        const receipt = await workerReceipt(db, id);
        if (receipt?.accepted === true) {
          res.json({ accepted: true, route: 'direct' });
          return;
        }
        if (
          !receipt ||
          receipt.accepted === false ||
          (!receipt.claimed && (!receipt.active || Date.now() - started > 10000))
        ) {
          res
            .status(409)
            .json({ error: 'The agent could not receive this message. Your draft is saved here.' });
          return;
        }
        if (Date.now() - started > 60000 || res.destroyed) {
          res
            .status(504)
            .json({ error: 'Delivery unconfirmed. Check the agent report before retrying.' });
          return;
        }
      }
    } finally {
      await db.query('DELETE FROM worker_messages WHERE id=$1', [id]);
    }
  });
  return router;
}
