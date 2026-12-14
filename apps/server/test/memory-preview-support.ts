import { randomUUID } from 'node:crypto';
import type { MemoryPreview, Teammate } from '@spark-outpost/contracts';
import { memoryHistoryState, startPreview } from '../src/memory/history/service.ts';
import { suggestionStepByRun, type SuggestionStep } from '../src/persistence/chat-suggestions.ts';
import type { Db } from '../src/persistence/db.ts';
import { setMemoryHistoryEnabled } from '../src/persistence/memory-preview.ts';
import { saveConnection } from '../src/persistence/setup.ts';
import { createTeammate } from '../src/persistence/teammates.ts';
import { settleSuggestionRun } from '../src/suggestions/execute.ts';
import type { SentChat } from '../src/suggestions/review-prompt.ts';
import { advanceSuggestions } from '../src/suggestions/service.ts';

export const HABIT_CUE = 'Always ';
const DAY_MS = 24 * 3_600_000;

export const daysAgo = (days: number) => new Date(Date.now() - days * DAY_MS);

export function seedSpark(db: Db, workspaceId: string, name: string): Promise<Teammate> {
  return createTeammate(db, workspaceId, {
    name,
    role: '',
    provider: null,
    model: null,
    effort: null,
    agentMode: null,
    level: null,
    instructions: `Standing rule of ${name}.`,
    projectIds: [],
  });
}

export interface SeedChat {
  workspaceId: string;
  sparkId?: string | null;
  kind?: 'chat' | 'crew';
  sessionType?: 'chat' | 'terminal';
  archived?: boolean;
  title?: string;
}

export async function seedChat(db: Db, chat: SeedChat): Promise<string> {
  const id = randomUUID();
  await db.query(
    `INSERT INTO conversations (id, workspace_id, title, kind, session_type, teammate_id,
       archived_at)
     VALUES ($1, $2, $3, $4, $5, $6, CASE WHEN $7 THEN now() END)`,
    [
      id,
      chat.workspaceId,
      chat.title ?? 'Seeded chat',
      chat.kind ?? 'chat',
      chat.sessionType ?? 'chat',
      chat.sparkId ?? null,
      chat.archived ?? false,
    ],
  );
  return id;
}

export interface SeedTurn {
  text: string;
  at: Date;
  source?: string | null;
  status?: string;
}

export async function seedTurn(db: Db, conversationId: string, turn: SeedTurn): Promise<string> {
  const messageId = randomUUID();
  await db.query(
    `INSERT INTO messages (id, conversation_id, role, content, created_at)
     VALUES ($1, $2, 'user', $3, $4)`,
    [messageId, conversationId, turn.text, turn.at],
  );
  const status = turn.status ?? 'succeeded';
  await db.query(
    `INSERT INTO runs (id, conversation_id, user_message_id, provider, status, mode, source,
       created_at, started_at, finished_at)
     VALUES ($1, $2, $3, 'claude', $4, 'do', $5, $6, $6,
       CASE WHEN $4 = 'succeeded' THEN $6::timestamptz + interval '40 seconds' END)`,
    [randomUUID(), conversationId, messageId, status, turn.source ?? null, turn.at],
  );
  await db.query(
    `INSERT INTO messages (id, conversation_id, role, content, created_at)
     VALUES ($1, $2, 'assistant', 'Done.', $3::timestamptz + interval '30 seconds')`,
    [randomUUID(), conversationId, turn.at],
  );
  return messageId;
}

export async function seedTypedChat(
  db: Db,
  chat: SeedChat,
  text: string,
  at: Date,
): Promise<{ chat: string; messageId: string }> {
  const id = await seedChat(db, chat);
  return { chat: id, messageId: await seedTurn(db, id, { text, at }) };
}

export async function turnHistoryOn(db: Db, workspaceId: string): Promise<void> {
  await setMemoryHistoryEnabled(db, workspaceId, true);
}

export async function beginPreview(
  db: Db,
  workspaceId: string,
  choice: { range: '30d' | 'all'; includeArchived?: boolean } = { range: 'all' },
): Promise<void> {
  await startPreview(db, workspaceId, {
    range: choice.range,
    includeArchived: choice.includeArchived ?? false,
  });
  await advanceSuggestions(db, workspaceId, false);
}

export interface RunningLabel {
  runId: string;
  sent: SentChat[];
  previewId: string | null;
}

export async function runningLabel(db: Db, workspaceId: string): Promise<RunningLabel | null> {
  const { rows } = await db.query<{ run_id: string }>(
    `SELECT run_id FROM chat_suggestion_runs WHERE workspace_id = $1 AND status = 'running'`,
    [workspaceId],
  );
  const runId = rows[0]?.run_id;
  const step = runId ? await suggestionStepByRun(db, runId) : null;
  if (!runId || !step || step.input.step !== 'label') return null;
  return { runId, sent: step.input.sent, previewId: step.input.previewId ?? null };
}

export async function labelReply(db: Db, sent: readonly SentChat[]): Promise<string> {
  const ids = sent.flatMap((chat) => chat.messageIds);
  const { rows } = await db.query<{ id: string; content: string }>(
    'SELECT id, content FROM messages WHERE id = ANY($1::uuid[])',
    [ids],
  );
  const content = new Map(rows.map((row) => [row.id, row.content] as const));
  return JSON.stringify({
    chats: sent.map((chat) => ({
      chatId: chat.chatId,
      outcome: 'completed',
      habits: chat.messageIds
        .filter((id) => content.get(id)?.startsWith(HABIT_CUE))
        .map((id) => ({ messageId: id, kind: 'preference', text: content.get(id) })),
    })),
  });
}

export async function answerLabel(db: Db, workspaceId: string): Promise<RunningLabel | null> {
  const label = await runningLabel(db, workspaceId);
  if (!label) return null;
  await settleSuggestionRun(db, label.runId, await labelReply(db, label.sent), null);
  return label;
}

export async function drainLabels(db: Db, workspaceId: string): Promise<RunningLabel[]> {
  const answered: RunningLabel[] = [];
  for (;;) {
    const label = await answerLabel(db, workspaceId);
    if (!label) return answered;
    answered.push(label);
  }
}

export async function everySentChat(db: Db, workspaceId: string): Promise<string[]> {
  const { rows } = await db.query<{ input: SuggestionStep }>(
    `SELECT input FROM chat_suggestion_runs WHERE workspace_id = $1 AND step = 'label'
     ORDER BY created_at`,
    [workspaceId],
  );
  return rows.flatMap((row) =>
    row.input.step === 'label' ? row.input.sent.map((chat) => chat.chatId) : [],
  );
}

export async function rowCount(db: Db, table: string): Promise<number> {
  const { rows } = await db.query<{ rows: number }>(`SELECT count(*)::int AS rows FROM ${table}`);
  return rows[0]!.rows;
}

export const SHORT = 'Always keep pull request summaries short.';
export const SEVERITY = 'Always lead reviews with the highest severity finding.';

export interface World {
  db: Db;
  workspaceId: string;
  other: string;
  juniper: Teammate;
  atlas: Teammate;
  otherJuniper: Teammate;
}

async function seedProfile(db: Db, workspaceId: string) {
  await db.query(
    `INSERT INTO profiles (workspace_id, display_name, default_provider, onboarding_completed_at)
     VALUES ($1, 'Test User', 'claude', now())`,
    [workspaceId],
  );
  await saveConnection(db, workspaceId, 'claude', {
    method: 'cli',
    detail: 'claude 1.0',
    summary: '',
    models: [],
  });
}

export async function seedWorld(db: Db, workspaceId: string): Promise<World> {
  const other = randomUUID();
  await db.query(`INSERT INTO workspaces (id, slug, name) VALUES ($1, 'other', 'Other')`, [other]);
  await seedProfile(db, workspaceId);
  await seedProfile(db, other);
  return {
    db,
    workspaceId,
    other,
    juniper: await seedSpark(db, workspaceId, 'Juniper'),
    atlas: await seedSpark(db, workspaceId, 'Atlas'),
    otherJuniper: await seedSpark(db, other, 'Juniper'),
  };
}

export async function seedCamp(world: World, name: string): Promise<string> {
  const id = randomUUID();
  await world.db.query(
    'INSERT INTO projects (id, workspace_id, name, root_path) VALUES ($1, $2, $3, $4)',
    [id, world.workspaceId, name, `/tmp/memory-preview/${name}`],
  );
  return id;
}

async function inCamp(db: Db, chat: string, projectId: string) {
  await db.query(
    'INSERT INTO conversation_projects (conversation_id, project_id, position) VALUES ($1, $2, 0)',
    [chat, projectId],
  );
}

export interface History {
  plain: string[];
  juniperChats: string[];
  atlasChat: string;
  quiet: string[];
}

export const HISTORY_CHATS = 28;
export const HISTORY_BATCHES = 5;
export const HISTORY_HABITS = 12;

export async function seedHistory(world: World): Promise<History> {
  const { db, workspaceId } = world;
  const [web, api] = [await seedCamp(world, 'web'), await seedCamp(world, 'api')];
  const plain: string[] = [];
  for (let index = 0; index < 8; index += 1) {
    const { chat } = await seedTypedChat(db, { workspaceId }, SHORT, daysAgo(index + 1));
    await inCamp(db, chat, index % 2 === 0 ? web : api);
    plain.push(chat);
  }
  const juniperChats: string[] = [];
  for (let index = 0; index < 3; index += 1) {
    const linked = { workspaceId, sparkId: world.juniper.id };
    juniperChats.push((await seedTypedChat(db, linked, SEVERITY, daysAgo(index + 2))).chat);
  }
  const atlasSeed = await seedTypedChat(
    db,
    { workspaceId, sparkId: world.atlas.id },
    SEVERITY,
    daysAgo(3),
  );
  const quiet: string[] = [];
  for (let index = 0; index < 16; index += 1) {
    const seeded = await seedTypedChat(db, { workspaceId }, `Fix bug ${index}`, daysAgo(index + 1));
    quiet.push(seeded.chat);
  }
  for (let index = 0; index < 4; index += 1) {
    const theirs = { workspaceId: world.other, sparkId: world.otherJuniper.id };
    await seedTypedChat(db, theirs, SEVERITY, daysAgo(2));
  }
  return { plain, juniperChats, atlasChat: atlasSeed.chat, quiet };
}

export async function currentPreview(db: Db, workspaceId: string): Promise<MemoryPreview> {
  const { preview } = await memoryHistoryState(db, workspaceId);
  if (!preview) throw new Error('No preview');
  return preview;
}
