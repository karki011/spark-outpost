import {
  campSectionFor,
  parseMemoryCommand,
  type MemoryCommandResult,
  type MemoryNames,
  type ParsedMemoryCommand,
} from '@spark-outpost/contracts';
import type { Db, Queryable } from '../persistence/db.ts';
import { userWroteTurn } from '../spark-mcp/actions/action-policy.ts';
import { chatCamp } from './camp/lines.ts';
import { applyMemoryCommand, type CommandTarget } from './command.ts';

export const SAID_BY_THE_USER: ReadonlySet<string | null> = new Set([
  null,
  'ui',
  'e2e',
  'bench',
  'queue',
  'voice',
]);

interface SaidRow {
  message_id: string;
  content: string;
  conversation_id: string;
  source: string | null;
}

interface TurnCommand {
  said: SaidRow;
  parsed: ParsedMemoryCommand;
}

async function saidOnThisComputer(
  db: Queryable,
  workspaceId: string,
  runId: string,
): Promise<SaidRow | null> {
  const { rows } = await db.query<SaidRow>(
    `SELECT m.id AS message_id, m.content, c.id AS conversation_id, r.source
     FROM runs r
     JOIN conversations c ON c.id = r.conversation_id
     JOIN messages m ON m.id = r.user_message_id
     WHERE r.id = $1 AND c.workspace_id = $2 AND r.parent_run_id IS NULL AND m.role = 'user'
       AND c.kind = 'chat' AND c.session_type = 'chat' AND r.remote_device_id IS NULL
       AND NOT EXISTS (SELECT 1 FROM attachments a WHERE a.message_id = m.id)`,
    [runId, workspaceId],
  );
  const said = rows[0];
  if (!said || !SAID_BY_THE_USER.has(said.source) || !/remember/i.test(said.content)) return null;
  return (await userWroteTurn(db, runId)) ? said : null;
}

async function memoryNames(
  db: Queryable,
  workspaceId: string,
  conversationId: string,
): Promise<MemoryNames> {
  const [sparks, profile, camp] = await Promise.all([
    db.query<{ id: string; name: string }>(
      'SELECT id, name FROM teammates WHERE workspace_id = $1 ORDER BY created_at, id',
      [workspaceId],
    ),
    db.query<{ name: string | null }>(
      'SELECT assistant_name AS name FROM profiles WHERE workspace_id = $1',
      [workspaceId],
    ),
    chatCamp(db, workspaceId, conversationId),
  ]);
  return { sparks: sparks.rows, assistantName: profile.rows[0]?.name ?? null, camp };
}

async function turnCommand(
  db: Queryable,
  workspaceId: string,
  runId: string,
): Promise<TurnCommand | null> {
  const said = await saidOnThisComputer(db, workspaceId, runId);
  if (!said) return null;
  const names = await memoryNames(db, workspaceId, said.conversation_id);
  const parsed = parseMemoryCommand(said.content, names);
  return parsed ? { said, parsed } : null;
}

export async function consumesMemoryCommand(
  db: Queryable,
  workspaceId: string,
  runId: string,
): Promise<boolean> {
  const command = await turnCommand(db, workspaceId, runId);
  return command !== null && command.parsed.kind !== 'rejected';
}

function targetOf(parsed: Exclude<ParsedMemoryCommand, { kind: 'rejected' }>): CommandTarget {
  if (parsed.kind === 'about_me') return { kind: 'about_me' };
  if (parsed.kind === 'camp') {
    const { id, name } = parsed.camp;
    return {
      kind: 'camp',
      campId: id,
      expectedName: name,
      section: campSectionFor(parsed.text),
    };
  }
  return { kind: 'spark', sparkId: parsed.spark.id, expectedName: parsed.spark.name };
}

export async function captureMemoryCommand(
  db: Db,
  workspaceId: string,
  runId: string,
): Promise<'none' | 'refused' | MemoryCommandResult> {
  const command = await turnCommand(db, workspaceId, runId);
  if (!command) return 'none';
  const { said, parsed } = command;
  if (parsed.kind === 'rejected') return 'refused';
  return applyMemoryCommand(db, workspaceId, {
    operationId: said.message_id,
    target: targetOf(parsed),
    text: parsed.text,
    origin: { conversationId: said.conversation_id },
    runId,
    messageId: said.message_id,
  });
}
