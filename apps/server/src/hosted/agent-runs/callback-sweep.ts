import { request as httpsRequest } from 'node:https';
import {
  AGENT_EVENT_HEADER,
  AGENT_SIGNATURE_HEADER,
  type AgentCallbackBody,
  type AgentRunEvent,
  type AgentRunView,
} from '@spark-outpost/contracts';
import type { Db } from '../../persistence/db.ts';
import { chatAccess } from '../run-access.ts';
import { signatureOf, signingKeyFor, type SigningSecrets } from '../agent-tokens/signing.ts';
import { publicOnlyLookup } from './callback-address.ts';
import {
  dueCallbacks,
  markChecked,
  markFailed,
  markSent,
  type DueCallback,
} from './callback-store.ts';
import { agentRunView } from './service.ts';

export const CALLBACK_SWEEP_MS = 15_000;
const SEND_TIMEOUT_MS = 10_000;
const SEND_DEADLINE_MS = 30_000;
const RETRIES = 8;
const FIRST_RETRY_SECONDS = 30;
const LAST_RETRY_SECONDS = 60 * 60;

export interface CallbackDeps {
  db: Db;
  workspaceId: string;
  secrets: SigningSecrets;
  send?: SendCallback;
  now?: () => Date;
}

export type SendCallback = (
  url: string,
  body: string,
  headers: Record<string, string>,
) => Promise<number>;

interface Due {
  event: AgentRunEvent;
  key: string;
}

const PHASES: Partial<Record<AgentRunView['status'], AgentRunEvent>> = {
  failed: 'run.failed',
  stopped: 'run.stopped',
};

async function latestRunId(db: Db, conversationId: string): Promise<string | null> {
  const { rows } = await db.query<{ id: string }>(
    `SELECT id FROM runs WHERE conversation_id = $1 AND parent_run_id IS NULL
     ORDER BY created_at DESC LIMIT 1`,
    [conversationId],
  );
  return rows[0]?.id ?? null;
}

function phaseOf(view: AgentRunView): AgentRunEvent | null {
  if (view.working) return view.pendingCards.length > 0 ? 'run.needs_you' : null;
  return PHASES[view.status] ?? 'run.finished';
}

function sentPull(key: string | null): string {
  return key?.split('|')[2] ?? '';
}

export function dueEvent(view: AgentRunView, runId: string, sentKey: string | null): Due | null {
  const phase = phaseOf(view);
  const pull = view.prUrl ?? '';
  const cards = view.pendingCards.map((card) => card.id).join(',');
  const key = `${runId}|${phase ?? 'working'}|${pull}|${phase === 'run.needs_you' ? cards : ''}`;
  if (key === sentKey) return null;
  if (phase) return { event: phase, key };
  if (pull && pull !== sentPull(sentKey)) return { event: 'run.pull_request', key };
  return null;
}

export const sendOverHttps: SendCallback = (url, body, headers) =>
  new Promise((resolve, reject) => {
    const sent = httpsRequest(
      url,
      {
        method: 'POST',
        headers: { ...headers, 'Content-Length': Buffer.byteLength(body) },
        lookup: publicOnlyLookup as never,
        timeout: SEND_TIMEOUT_MS,
      },
      (response) => {
        response.resume();
        response.on('end', () => {
          clearTimeout(deadline);
          resolve(response.statusCode ?? 0);
        });
        response.on('error', fail);
      },
    );
    const fail = (error: Error) => {
      clearTimeout(deadline);
      reject(error);
    };
    const deadline = setTimeout(
      () => sent.destroy(new Error('The callback took too long.')),
      SEND_DEADLINE_MS,
    );
    sent.on('timeout', () => sent.destroy(new Error('The callback timed out.')));
    sent.on('error', fail);
    sent.end(body);
  });

function retryIn(attempts: number): number {
  return Math.min(FIRST_RETRY_SECONDS * 2 ** (attempts - 1), LAST_RETRY_SECONDS);
}

async function deliver(deps: CallbackDeps, callback: DueCallback): Promise<void> {
  const runId = await latestRunId(deps.db, callback.conversationId);
  if (!runId) return markChecked(deps.db, callback.conversationId, false);
  const chat = await chatAccess(deps.db, deps.workspaceId, callback.conversationId, {
    kind: 'local',
  });
  const view = await agentRunView(deps.db, chat);
  const due = dueEvent(view, runId, callback.sentKey);
  if (!due) return markChecked(deps.db, callback.conversationId, !view.working);
  const sentAt = (deps.now?.() ?? new Date()).toISOString();
  const payload: AgentCallbackBody = { event: due.event, sentAt, run: view };
  const body = JSON.stringify(payload);
  const key = await signingKeyFor(deps.secrets, callback.tokenId);
  const timestamp = String(Math.floor(Date.parse(sentAt) / 1000));
  const headers = {
    'Content-Type': 'application/json',
    'User-Agent': 'spark-outpost',
    [AGENT_EVENT_HEADER]: due.event,
    [AGENT_SIGNATURE_HEADER]: signatureOf(key, timestamp, body),
  };
  const status = await (deps.send ?? sendOverHttps)(callback.url, body, headers).catch(() => 0);
  if (status >= 200 && status < 300) {
    await markSent(deps.db, callback.conversationId, due.key);
    return;
  }
  const attempts = (callback.pendingKey === due.key ? callback.attempts : 0) + 1;
  if (attempts > RETRIES) {
    console.error('Gave up on an agent callback after', RETRIES, 'tries:', due.event);
    await markSent(deps.db, callback.conversationId, due.key);
    return;
  }
  await markFailed(deps.db, callback.conversationId, due.key, attempts, retryIn(attempts));
}

export async function sweepCallbacks(deps: CallbackDeps): Promise<void> {
  for (const callback of await dueCallbacks(deps.db, deps.workspaceId)) {
    await deliver(deps, callback).catch(async (error: unknown) => {
      console.error('Could not send an agent callback', (error as Error).message);
      await markChecked(deps.db, callback.conversationId, false).catch(() => undefined);
    });
  }
}

export function startCallbackSweep(deps: CallbackDeps): () => void {
  let running = false;
  const timer = setInterval(() => {
    if (running) return;
    running = true;
    void sweepCallbacks(deps)
      .catch((error: unknown) => {
        console.error('Could not check agent callbacks', (error as Error).message);
      })
      .finally(() => {
        running = false;
      });
  }, CALLBACK_SWEEP_MS);
  timer.unref();
  return () => clearInterval(timer);
}
