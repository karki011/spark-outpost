import { appendFileSync } from 'node:fs';
import { createInterface } from 'node:readline';

interface Call {
  id?: number;
  method?: string;
  params?: Record<string, unknown>;
}

const MODEL = {
  id: 'gpt-test',
  model: 'gpt-test',
  displayName: 'GPT Test',
  description: '',
  hidden: false,
  supportedReasoningEfforts: [{ reasoningEffort: 'medium', description: '' }],
  defaultReasoningEffort: 'medium',
  inputModalities: ['text', 'image'],
  additionalSpeedTiers: [],
  serviceTiers: [],
  defaultServiceTier: null,
  isDefault: true,
};

const threadId = '01900000-0000-7000-8000-000000000001';
const subagentId = '01900000-0000-7000-8000-000000000002';
const send = (message: object) =>
  process.stdout.write(`${JSON.stringify({ jsonrpc: '2.0', ...message })}\n`);
const notify = (method: string, params: object) => send({ method, params });
const textOf = (params: Record<string, unknown>) =>
  (params.input as { text?: string }[]).map((part) => part.text ?? '').join('\n');

let turns = 0;
let open: string | null = null;

function refusesSettings(params: Record<string, unknown>): boolean {
  const refuses = process.env.FAKE_CODEX_SETTINGS_FAIL;
  if (refuses === 'full-access') return JSON.stringify(params).includes('dangerFullAccess');
  return refuses === 'always' || (Boolean(refuses) && open !== null);
}

function userConfig() {
  const roots = process.env.FAKE_CODEX_WRITABLE_ROOTS;
  return roots ? { sandbox_workspace_write: { writable_roots: roots.split(':') } } : {};
}

function turn(id: string, status: string) {
  return {
    id,
    clientTurnId: null,
    rootTurnId: null,
    items: [],
    itemsView: 'full',
    status,
    error: null,
    startedAt: 0,
    completedAt: null,
    durationMs: null,
  };
}

function item(turnId: string, value: object) {
  const params = { threadId, turnId, item: value, startedAtMs: 0, completedAtMs: 0 };
  notify('item/started', params);
  notify('item/completed', params);
}

function complete(turnId: string, status: string) {
  open = null;
  notify('turn/completed', { threadId, turn: turn(turnId, status) });
}

function endSubagent(status: string) {
  notify('turn/completed', { threadId: subagentId, turn: turn('helper-turn', status) });
}

function startTurn(params: Record<string, unknown>) {
  turns += 1;
  const id = `turn-${turns}`;
  open = id;
  notify('turn/started', { threadId, turn: turn(id, 'inProgress') });
  const text = textOf(params);
  if (process.env.FAKE_CODEX_DELEGATES === String(turns)) {
    const child = { agentThreadId: subagentId, agentPath: '/root/helper', kind: 'started' };
    item(id, { type: 'subAgentActivity', id: 'spawn', ...child });
    notify('turn/started', { threadId: subagentId, turn: turn('helper-turn', 'inProgress') });
  }
  if (text.startsWith('#wait')) return id;
  if (text.startsWith('#ask') || process.env.FAKE_CODEX_ASKS === String(turns)) {
    const questions = [{ title: 'Which store?', options: ['Redis', 'Postgres'] }];
    const asked = { type: 'agentMessage', id: 'asked', text: '', delivery: 'async', questions };
    setTimeout(() => {
      item(id, asked);
      if (!text.startsWith('#ask and work')) complete(id, 'completed');
    }, 20);
    return id;
  }
  const answer = { type: 'agentMessage', id: `answer-${id}`, text: `answered ${id}`, phase: null };
  setTimeout(() => {
    notify('item/started', { threadId, turnId: id, item: { ...answer, text: '' }, startedAtMs: 0 });
    notify('item/agentMessage/delta', {
      threadId,
      turnId: id,
      itemId: answer.id,
      delta: answer.text,
    });
    notify('item/completed', { threadId, turnId: id, item: answer, completedAtMs: 0 });
    if (!text.startsWith('#say')) complete(id, 'completed');
    if (process.env.FAKE_CODEX_GOES_ON) {
      notify('turn/started', { threadId, turn: turn('own-turn', 'inProgress') });
    }
  }, 20);
  return id;
}

function answer(method: string, params: Record<string, unknown>): object {
  switch (method) {
    case 'initialize':
      return { userAgent: 'codex/0.180.0', codexHome: process.env.CODEX_HOME, platformOs: 'macos' };
    case 'account/read':
      return { account: { type: 'apiKey' }, requiresOpenaiAuth: false };
    case 'config/read':
      return { config: userConfig(), origins: {}, layers: null };
    case 'configRequirements/read':
      return { requirements: null };
    case 'model/list':
      return { data: [MODEL], nextCursor: null };
    case 'thread/start':
      return {
        thread: { id: threadId, sessionId: threadId, turns: [], cwd: params.cwd, path: null },
        model: MODEL.id,
        modelProvider: 'openai',
        serviceTier: null,
        cwd: params.cwd,
        approvalPolicy: 'on-request',
        approvalsReviewer: 'user',
        sandbox: { type: 'readOnly' },
        activePermissionProfile: null,
        reasoningEffort: 'medium',
      };
    case 'turn/start':
      return { turn: turn(startTurn(params), 'inProgress') };
    case 'turn/steer':
      if (!textOf(params).includes('#unread')) {
        item(open!, {
          type: 'userMessage',
          id: `steer-${turns}`,
          clientId: params.clientUserMessageId ?? null,
          content: params.input,
        });
      }
      return { turnId: open };
    case 'turn/interrupt':
      setTimeout(() => {
        if (params.threadId === threadId) complete(String(params.turnId), 'interrupted');
        else endSubagent('interrupted');
      }, 20);
      return {};
    default:
      return { data: [], nextCursor: null };
  }
}

createInterface({ input: process.stdin }).on('line', (line) => {
  const { id, method, params = {} } = JSON.parse(line) as Call;
  if (!method) return;
  appendFileSync(process.env.FAKE_CODEX_LOG!, `${JSON.stringify({ method, params })}\n`);
  if (id === undefined) return;
  if (method === 'turn/steer' && open === null) {
    send({ id, error: { code: -32600, message: 'no active turn to steer' } });
    return;
  }
  if (method === 'thread/settings/update') {
    const reply = refusesSettings(params)
      ? { id, error: { code: -32600, message: 'refused' } }
      : { id, result: answer(method, params) };
    setTimeout(() => send(reply), Number(process.env.FAKE_CODEX_SETTINGS_DELAY_MS ?? 0));
    return;
  }
  if (method === 'turn/interrupt' && process.env.FAKE_CODEX_INTERRUPT_FAIL) {
    send({ id, error: { code: -32600, message: 'refused' } });
    setTimeout(() => complete(String(params.turnId), 'failed'), 20);
    return;
  }
  send({ id, result: answer(method, params) });
});
