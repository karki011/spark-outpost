import { randomUUID } from 'node:crypto';
import type { MemoryLearnedEntry } from '@spark-outpost/contracts';
import { memoryLearningState, setMemoryLearning } from '../src/memory/learned/service.ts';
import { deriveSuggestions } from '../src/memory/review/derive.ts';
import type { Db } from '../src/persistence/db.ts';
import { seedCamp, seedChat, type World } from './memory-preview-support.ts';
import { START, review, suggestionsOn } from './memory-suggestions-support.ts';

export const SHORT_REPLIES = 'Always keep replies short';
export const DETAILED_REPLIES = 'Always give detailed replies';
export const SHORT_SUMMARIES = 'Always keep PR summaries short';
export const BULLETS = 'Always use bullet points';

export const hoursAfter = (at: Date, hours: number) => new Date(at.getTime() + hours * 3_600_000);

export async function learningOn(db: Db, workspaceId: string, now = START): Promise<void> {
  await suggestionsOn(db, workspaceId, now);
  await setMemoryLearning(db, workspaceId, { enabled: true, noticed: true });
}

export async function campChat(
  world: World,
  camp: string | null,
  sparkId: string | null = null,
): Promise<string> {
  const chat = await seedChat(world.db, { workspaceId: world.workspaceId, sparkId });
  if (camp) {
    await world.db.query(
      `INSERT INTO conversation_projects (conversation_id, project_id, position)
       VALUES ($1, $2, 0)`,
      [chat, camp],
    );
  }
  return chat;
}

export interface Asked {
  chat: string;
  text: string;
  at: Date;
  habit?: string;
  acting?: string | null;
}

export async function ask(world: World, asked: Asked): Promise<string> {
  const { db, workspaceId } = world;
  const messageId = randomUUID();
  await db.query(
    `INSERT INTO messages (id, conversation_id, role, content, created_at)
     VALUES ($1, $2, 'user', $3, $4)`,
    [messageId, asked.chat, asked.text, asked.at],
  );
  await db.query(
    `INSERT INTO runs (id, conversation_id, user_message_id, provider, status, mode,
       acting_teammate_id, created_at, started_at, finished_at)
     VALUES ($1, $2, $3, 'claude', 'succeeded', 'do', $4, $5, $5, $5)`,
    [randomUUID(), asked.chat, messageId, asked.acting ?? null, asked.at],
  );
  await db.query(
    `INSERT INTO chat_reviews (conversation_id, workspace_id, prompt_version, state, outcome,
       reviewed_through, labelled_through)
     VALUES ($1, $2, 1, 'labelled', 'completed', $3, $3)
     ON CONFLICT (conversation_id) DO UPDATE
       SET reviewed_through = EXCLUDED.reviewed_through,
         labelled_through = EXCLUDED.labelled_through`,
    [asked.chat, workspaceId, asked.at],
  );
  await db.query(
    `INSERT INTO chat_review_habits (id, workspace_id, conversation_id, message_id, kind, text,
       created_at)
     VALUES ($1, $2, $3, $4, 'preference', $5, $6)`,
    [randomUUID(), workspaceId, asked.chat, messageId, asked.habit ?? asked.text, asked.at],
  );
  return messageId;
}

export interface Camps {
  web: string;
  api: string;
  webChat: string;
  apiChat: string;
}

export async function seedCamps(world: World): Promise<Camps> {
  const [web, api] = [await seedCamp(world, 'web'), await seedCamp(world, 'api')];
  return {
    web,
    api,
    webChat: await campChat(world, web),
    apiChat: await campChat(world, api),
  };
}

export async function askAcrossCamps(
  world: World,
  camps: Camps,
  text: string,
  from: Date,
): Promise<string[]> {
  return [
    await ask(world, { chat: camps.webChat, text, at: from }),
    await ask(world, { chat: camps.apiChat, text: `${text} please`, at: hoursAfter(from, 1) }),
    await ask(world, { chat: camps.webChat, text, at: hoursAfter(from, 25) }),
  ];
}

export async function learned(db: Db, workspaceId: string, now: Date) {
  return (await memoryLearningState(db, workspaceId, now)).entries;
}

export const textsOf = (entries: readonly MemoryLearnedEntry[]) =>
  entries.map((entry) => entry.text);

export async function reviewAt(db: Db, workspaceId: string, now: Date): Promise<void> {
  await review(db, workspaceId, now);
  await deriveSuggestions(db, workspaceId, now);
}
