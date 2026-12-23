import {
  cardSwitch,
  holdsToConfirm,
  macOnlyCard,
  serviceNowAsksAlways,
  type Approval,
  type AskSparkAnswer,
  type AssistantActs,
  type SparkAction,
} from '@spark-outpost/contracts';
import { getApproval } from '../../persistence/approvals.ts';
import type { Queryable } from '../../persistence/db.ts';
import { MAC_CARD_REFUSAL, remoteDecision, switchRefusal } from '../../remote/policy.ts';
import { CARD_ROUTE } from '../../remote/route-rules.ts';
import { runFromDevice } from '../../remote/run-mark.ts';
import { spokenRun } from '../../mac-control/offered.ts';
import { runOrigin } from '../../persistence/run-origin.ts';
import { remoteAccess } from '../../remote/store.ts';
import { LINKED_TITLE_MIN } from '../../companion/assistant-links.ts';
import type { ActionPath } from './action-policy.ts';

export const ASK_SPARK_REFUSALS = {
  voice:
    'Ask Spark never answers an approval card from a spoken question. Answer the card yourself.',
  ownCard: 'Ask Spark does not answer its own cards.',
  held: 'This card needs you to press and hold, so it stays with you. Answer it yourself in the chat.',
  instructions:
    'This card changes an agent instruction file, so it stays with you. Answer it yourself in the chat.',
  macOnly: 'Mac control, calendar and browser sign-in cards stay with you. Answer it yourself.',
  rules: 'A card that changes Spark rules stays with you. Answer it yourself on the Mac.',
  plugins: 'A card that turns a plugin on or off stays with you. Answer it yourself on the Mac.',
  crew: 'A card that changes a Spark or a workflow stays with you. Answer it yourself on the Mac.',
  linkRepo: 'A card that links a repo to a chat stays with you. Answer it yourself.',
  question: 'An agent’s question needs your own answer. Answer it yourself in the chat.',
  openAddress:
    'Only you open an address an agent asks for, in your own browser. Answer it yourself on the Mac.',
  callerSees:
    'This card tells a ServiceNow caller something (a comment, or resolving, closing or cancelling), so it stays with you. Answer it yourself in the chat.',
  notWaiting: 'That card is no longer waiting for an answer.',
  noOption: 'This card has no Allow once or Deny answer, so it stays with you.',
  terminal: 'Ask Spark does not act on Terminal sessions. Use the session itself.',
  assistantChat: 'Ask Spark does not act on its own conversation.',
  archived: 'That chat is archived. Open it from Archived first if you want to message it.',
  tabs: 'A question that mentioned browser tabs never answers another chat’s card. Answer it yourself.',
} as const;

export async function tabQuestionRun(db: Queryable, runId: string): Promise<boolean> {
  return (await runOrigin(db, runId)) === 'pages';
}

interface Route {
  method: string;
  path: string;
}

const PLACEHOLDER = '00000000-0000-4000-8000-000000000000';

function routeOf(action: SparkAction): Route | null {
  if (action.action === 'comment_ticket') {
    return { method: 'POST', path: `/api/tickets/linear/${PLACEHOLDER}/comments` };
  }
  if (action.action === 'transition_ticket') {
    return { method: 'POST', path: `/api/tickets/linear/${PLACEHOLDER}/transition` };
  }
  if (action.action === 'send_to_chat') {
    return { method: 'POST', path: `/api/conversations/${PLACEHOLDER}/queue` };
  }
  if (action.action === 'start_threads') return { method: 'POST', path: '/api/conversations' };
  if (action.action === 'stop_thread') {
    return { method: 'POST', path: `/api/runs/${PLACEHOLDER}/cancel` };
  }
  if (action.action === 'settle_thread') {
    return { method: 'POST', path: `/api/threads/${PLACEHOLDER}/settle` };
  }
  if (action.action === 'workflow_control' && action.op === 'run') {
    return { method: 'POST', path: `/api/workflows/${PLACEHOLDER}/runs` };
  }
  if (action.action === 'workflow_control' && action.op === 'stop') {
    return { method: 'POST', path: `/api/workflow-runs/${PLACEHOLDER}/stop` };
  }
  if (action.action !== 'ask_spark') return null;
  switch (action.op) {
    case 'start_chat':
      return { method: 'POST', path: '/api/conversations' };
    case 'hand_to_spark':
      return action.conversationId
        ? { method: 'POST', path: `/api/conversations/${PLACEHOLDER}/queue` }
        : { method: 'POST', path: '/api/conversations' };
    case 'send_message':
      return { method: 'POST', path: `/api/conversations/${PLACEHOLDER}/queue` };
    case 'stop_turn':
      return { method: 'POST', path: `/api/runs/${PLACEHOLDER}/cancel` };
    case 'archive_chat':
      return { method: 'PATCH', path: `/api/conversations/${PLACEHOLDER}` };
    case 'answer_card': {
      const [method, path] = CARD_ROUTE.split(' ') as [string, string];
      return { method, path: path.replace(':id', PLACEHOLDER) };
    }
    case 'pause_spark':
    case 'resume_spark':
      return { method: 'PUT', path: '/api/spark-pause' };
    case 'start_ticket':
      return { method: 'POST', path: `/api/tickets/linear/${PLACEHOLDER}/start` };
    case 'clear_finished':
      return { method: 'POST', path: `/api/attention/chats/${PLACEHOLDER}/read` };
    case 'dismiss_meeting':
      return { method: 'PUT', path: '/api/calendar/marks' };
    case 'set_aside':
      return { method: 'POST', path: `/api/attention/${PLACEHOLDER}/set-aside` };
    case 'snooze_meeting':
    case 'join_meeting':
      return { method: 'POST', path: `/api/island/requests/${PLACEHOLDER}/claim` };
  }
}

function waitsOnItsCard(action: SparkAction): boolean {
  if (action.action === 'workflow_control') return action.op !== 'run' && action.op !== 'stop';
  return (
    action.action === 'crew_edit' || action.action === 'link_repo' || action.action === 'clone_repo'
  );
}

function crewCard(action: SparkAction['action'] | undefined): boolean {
  return (
    action === 'crew_edit' ||
    action === 'create_teammate' ||
    action === 'update_teammate' ||
    action === 'delete_teammate' ||
    action === 'workflow_control'
  );
}

export interface CardChat {
  id: string;
  title: string;
  terminal: boolean;
}

export function cardRefusal(
  approval: Approval | null,
  cardChat: CardChat | null,
  assistantChat: string | null,
): string | null {
  if (!approval || !cardChat || approval.status !== 'pending') return ASK_SPARK_REFUSALS.notWaiting;
  if (cardChat.id === assistantChat) return ASK_SPARK_REFUSALS.ownCard;
  if (cardChat.terminal) return ASK_SPARK_REFUSALS.terminal;
  if (holdsToConfirm(approval.payload)) return ASK_SPARK_REFUSALS.held;
  if (approval.payload.instructionFiles !== undefined) return ASK_SPARK_REFUSALS.instructions;
  if (approval.payload.sparkAction?.action === 'db_write')
    return 'Only the user can decide a database write.';
  if (approval.payload.form) return ASK_SPARK_REFUSALS.question;
  if (approval.payload.openAddress) return ASK_SPARK_REFUSALS.openAddress;
  if (approval.payload.sparkAction?.action === 'rules_edit') return ASK_SPARK_REFUSALS.rules;
  if (approval.payload.sparkAction?.action === 'plugins_edit') return ASK_SPARK_REFUSALS.plugins;
  if (crewCard(approval.payload.sparkAction?.action)) return ASK_SPARK_REFUSALS.crew;
  const repoAction = approval.payload.sparkAction?.action;
  if (repoAction === 'link_repo' || repoAction === 'clone_repo') return ASK_SPARK_REFUSALS.linkRepo;
  if (macOnlyCard(approval.payload)) return ASK_SPARK_REFUSALS.macOnly;
  const action = approval.payload.sparkAction;
  if (action && serviceNowAsksAlways(action)) return ASK_SPARK_REFUSALS.callerSees;
  if (approval.payload.sparkAction?.action === 'browser_sign_in') return ASK_SPARK_REFUSALS.macOnly;
  const answers = new Set(approval.options.map((option) => option.kind));
  if (!answers.has('allow_once') || !answers.has('reject_once')) return ASK_SPARK_REFUSALS.noOption;
  return null;
}

async function chatOfRun(
  db: Queryable,
  workspaceId: string,
  runId: string,
): Promise<CardChat | null> {
  const { rows } = await db.query<{ id: string; title: string; session_type: string | null }>(
    `SELECT c.id, c.title, c.session_type FROM runs r JOIN conversations c ON c.id = r.conversation_id
     WHERE r.id = $1 AND c.workspace_id = $2`,
    [runId, workspaceId],
  );
  const row = rows[0];
  return row ? { id: row.id, title: row.title, terminal: row.session_type === 'terminal' } : null;
}

export async function assistantChatOf(db: Queryable, workspaceId: string): Promise<string | null> {
  const { rows } = await db.query<{ id: string | null }>(
    'SELECT assistant_conversation_id AS id FROM profiles WHERE workspace_id = $1',
    [workspaceId],
  );
  return rows[0]?.id ?? null;
}

export async function cardRefusalFor(
  db: Queryable,
  workspaceId: string,
  approvalId: string,
): Promise<{ approval: Approval | null; chat: CardChat | null; refusal: string | null }> {
  const approval = await getApproval(db, approvalId);
  const chat = approval ? await chatOfRun(db, workspaceId, approval.runId) : null;
  const assistant = await assistantChatOf(db, workspaceId);
  return { approval, chat, refusal: cardRefusal(approval, chat, assistant) };
}

export async function deviceRefusal(
  db: Queryable,
  workspaceId: string,
  runId: string,
  action: SparkAction,
  card: Approval | null = null,
): Promise<string | null> {
  if (!(await runFromDevice(db, runId))) return null;
  if (waitsOnItsCard(action)) return null;
  const route = routeOf(action);
  if (!route) return 'This is only available on your Mac.';
  const { switches } = await remoteAccess(db, workspaceId);
  const decision = remoteDecision(route.method, route.path, switches);
  if (decision.kind !== 'allow') {
    return decision.kind === 'refuse' ? decision.reason : 'This is only available on your Mac.';
  }
  if (!card) return null;
  if (macOnlyCard(card.payload)) return MAC_CARD_REFUSAL;
  const needed = cardSwitch(card.payload);
  return needed && !switches[needed] ? switchRefusal(needed) : null;
}

export async function assistantRefusal(
  db: Queryable,
  workspaceId: string,
  runId: string,
  action: SparkAction,
): Promise<string | null> {
  const answering = action.action === 'ask_spark' && action.op === 'answer_card';
  let card: Approval | null = null;
  if (answering) {
    if (await spokenRun(db, runId)) return ASK_SPARK_REFUSALS.voice;
    if (await tabQuestionRun(db, runId)) return ASK_SPARK_REFUSALS.tabs;
    const checked = await cardRefusalFor(db, workspaceId, action.approvalId ?? PLACEHOLDER);
    if (checked.refusal) return checked.refusal;
    card = checked.approval;
  }
  return deviceRefusal(db, workspaceId, runId, action, card);
}

export async function assistantActs(db: Queryable, workspaceId: string): Promise<AssistantActs> {
  const { rows } = await db.query<{ acts: AssistantActs }>(
    'SELECT assistant_acts AS acts FROM profiles WHERE workspace_id = $1',
    [workspaceId],
  );
  return rows[0]?.acts ?? 'manual';
}

const ANSWER_VERBS: Record<AskSparkAnswer, string> = {
  allow_once: 'allow|approve|accept',
  deny: 'deny|reject|decline|refuse',
};

const HOLDS_BACK =
  /\b(?:not|never|no|nothing|none|nobody|neither|nor|without|unless|until|yet|wait|hold|stop|don['’]?t|won['’]?t|can['’]?t|shouldn['’]?t)\b/i;

function sentenceAround(text: string, at: number): string {
  const start = Math.max(...['.', '!', ';', '\n'].map((mark) => text.lastIndexOf(mark, at)));
  const ends = ['.', '!', ';', '\n']
    .map((mark) => text.indexOf(mark, at))
    .filter((index) => index >= 0);
  return text.slice(start + 1, ends.length > 0 ? Math.min(...ends) : text.length);
}

function escapeRegExp(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function mentionOf(name: string, flags: string): RegExp {
  return new RegExp(`(?<![\\p{L}\\p{N}])${escapeRegExp(name)}(?![\\p{L}\\p{N}])`, flags);
}

export function mentions(text: string, words: string, shortest: number): boolean {
  const name = words.trim();
  if (name.length < shortest) return false;
  return mentionOf(name, 'iu').test(text);
}

export function replaceMentions(text: string, words: string, replacement: string): string {
  const name = words.trim();
  return name === '' ? text : text.replace(mentionOf(name, 'giu'), replacement);
}

export function namesChat(text: string, title: string): boolean {
  return mentions(text, title, LINKED_TITLE_MIN);
}

export function commandNames(request: string, verbs: string, title: string): boolean {
  const text = request.trim();
  if (text.includes('?')) return false;
  const command = new RegExp(
    `(?:^|[.!;:,]\\s*|\\b(?:please|then|and|now|just)\\s+)(${verbs})\\b`,
    'gi',
  );
  return [...text.matchAll(command)].some((match) => {
    const verbAt = match.index + match[0].length - (match[1]?.length ?? 0);
    const sentence = sentenceAround(text, verbAt);
    return !HOLDS_BACK.test(sentence) && namesChat(sentence, title);
  });
}

export function askedToAnswer(question: string, answer: AskSparkAnswer, title: string): boolean {
  return commandNames(question, ANSWER_VERBS[answer], title);
}

async function questionOf(db: Queryable, runId: string): Promise<string> {
  const { rows } = await db.query<{ content: string }>(
    'SELECT m.content FROM runs r JOIN messages m ON m.id = r.user_message_id WHERE r.id = $1',
    [runId],
  );
  return rows[0]?.content ?? '';
}

export async function assistantPath(
  db: Queryable,
  workspaceId: string,
  runId: string,
  action: SparkAction,
): Promise<ActionPath> {
  if ((await assistantActs(db, workspaceId)) !== 'act') return 'confirm';
  if (await tabQuestionRun(db, runId)) return 'confirm';
  if (action.action === 'ask_spark' && action.op === 'hand_to_spark') {
    if (!action.conversationId) return 'perform';
    const named = namesChat(await questionOf(db, runId), action.handoff?.place.name ?? '');
    return named ? 'perform' : 'confirm';
  }
  if (action.action !== 'ask_spark' || action.op !== 'answer_card') return 'perform';
  const question = await questionOf(db, runId);
  const { chat } = await cardRefusalFor(db, workspaceId, action.approvalId ?? PLACEHOLDER);
  if (!chat) return 'confirm';
  return askedToAnswer(question, action.answer ?? 'deny', chat.title) ? 'perform' : 'confirm';
}
