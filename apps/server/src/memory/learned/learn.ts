import { createHash } from 'node:crypto';
import {
  memoryLearnedText,
  memoryLineKey,
  type MemoryDestination,
  type MemoryLearnedPreference,
} from '@spark-outpost/contracts';
import type { Queryable } from '../../persistence/db.ts';
import { newId } from '../../persistence/ids.ts';
import { localDay } from '../../recap/week.ts';
import { insertReceipt } from '../receipts.ts';
import { suppressionHash, type Suppressions } from '../review/suppress.ts';
import { classifyPreference, nominated } from './classify.ts';
import { staleBefore } from './entries.ts';
import {
  deletePointer,
  insertPointer,
  learnedRows,
  memoryLearningEnabled,
  pauseLearned,
  requestHash,
  resumeLearned,
  type LearnedRow,
} from './store.ts';
import { cite, hasRoom, qualifies, type Pointer } from './window.ts';

export interface LearnHabit {
  text: string;
  typed: string;
  typedAt: Date;
  messageId: string;
  projectId: string | null;
  sparkId: string | null;
  recorded: boolean;
}

export interface LearnKnown {
  open: Map<string, unknown>;
  saved: ReadonlySet<string>;
  forgotten: ReadonlySet<string>;
  suppressions: Suppressions;
}

export interface Learning {
  observe(habit: LearnHabit): Promise<boolean>;
  reconcile(left: number, reviewId: string): Promise<number>;
}

export const scopedKey = (sparkId: string | null, key: string) => `${sparkId ?? ''}|${key}`;

const rowKey = (sparkId: string | null, preference: MemoryLearnedPreference) =>
  `${sparkId ?? ''}|${preference.category}|${preference.value}`;

function newest(row: LearnedRow): Date | null {
  return row.pointers.reduce<Date | null>(
    (latest, pointer) => (!latest || pointer.typedAt > latest ? pointer.typedAt : latest),
    null,
  );
}

function oldest(row: LearnedRow): Date | null {
  return row.pointers.reduce<Date | null>(
    (first, pointer) => (!first || pointer.typedAt < first ? pointer.typedAt : first),
    null,
  );
}

class Pass implements Learning {
  private readonly rows = new Map<string, LearnedRow>();

  constructor(
    private readonly db: Queryable,
    private readonly workspaceId: string,
    private readonly now: Date,
    private readonly known: LearnKnown,
    stored: readonly LearnedRow[],
  ) {
    for (const row of stored) this.rows.set(rowKey(row.sparkId, row), row);
  }

  private held(sparkId: string | null, text: string, at: Date): boolean {
    const key = memoryLineKey(text);
    if (sparkId === null && this.known.forgotten.has(key)) return true;
    const hash = suppressionHash(this.workspaceId, sparkId, key);
    return this.known.suppressions.blocks(sparkId, hash, at);
  }

  private saved(row: Pick<LearnedRow, 'sparkId' | 'text'>): boolean {
    return this.known.saved.has(scopedKey(row.sparkId, memoryLineKey(row.text)));
  }

  private async candidate(
    sparkId: string | null,
    preference: MemoryLearnedPreference,
    text: string,
  ): Promise<LearnedRow> {
    const key = rowKey(sparkId, preference);
    const known = this.rows.get(key);
    if (known) return known;
    const row: LearnedRow = {
      id: newId(),
      sparkId,
      category: preference.category,
      value: preference.value,
      text,
      status: 'candidate',
      pauseReason: null,
      pausedAt: null,
      lastSupportedAt: null,
      pointers: [],
    };
    await this.db.query(
      `INSERT INTO memory_learned (id, workspace_id, teammate_id, category, value, created_at)
       VALUES ($1, $2, $3, $4, $5, $6)`,
      [row.id, this.workspaceId, sparkId, row.category, row.value, this.now],
    );
    this.rows.set(key, row);
    return row;
  }

  async observe(habit: LearnHabit): Promise<boolean> {
    if (habit.sparkId !== null && !habit.recorded) return false;
    const preference = nominated(habit.text, habit.typed);
    const text = preference && memoryLearnedText(preference.category, preference.value);
    if (!preference || !text) return false;
    if (this.held(habit.sparkId, text, habit.typedAt)) return false;
    if (this.saved({ sparkId: habit.sparkId, text })) return false;
    const row = await this.candidate(habit.sparkId, preference, text);
    const pointer: Pointer = {
      messageId: habit.messageId,
      projectId: habit.projectId,
      typedAt: habit.typedAt,
      typedDay: localDay(habit.typedAt),
      textHash: requestHash(this.workspaceId, habit.typed),
    };
    const cited = cite(row.pointers, pointer);
    if (cited.add) {
      const { drop } = cited;
      if (drop) {
        await deletePointer(this.db, row.id, drop.messageId);
        row.pointers = row.pointers.filter((kept) => kept !== drop);
      }
      await insertPointer(this.db, row.id, pointer);
      row.pointers.push(pointer);
      if (!row.lastSupportedAt || pointer.typedAt > row.lastSupportedAt) {
        row.lastSupportedAt = pointer.typedAt;
      }
    }
    return row.status === 'active';
  }

  private contradicted(row: LearnedRow): boolean {
    const first = oldest(row);
    if (!first) return false;
    return [...this.rows.values()].some(
      (other) =>
        other !== row &&
        other.sparkId === row.sparkId &&
        other.category === row.category &&
        other.pointers.some((pointer) => pointer.typedAt > first),
    );
  }

  private admissible(row: LearnedRow): boolean {
    const latest = newest(row);
    if (!latest || latest <= staleBefore(this.now)) return false;
    if (!qualifies(row.pointers, row.sparkId === null)) return false;
    if (this.contradicted(row) || this.saved(row)) return false;
    return !this.held(row.sparkId, row.text, latest);
  }

  private taken(row: LearnedRow): boolean {
    return [...this.rows.values()].some(
      (other) =>
        other !== row &&
        other.status !== 'candidate' &&
        other.sparkId === row.sparkId &&
        other.category === row.category,
    );
  }

  private room(row: LearnedRow): boolean {
    const entries = [...this.rows.values()].filter((other) => other.status !== 'candidate');
    const scope = entries.filter((other) => other.sparkId === row.sparkId);
    return hasRoom(
      {
        workspaceLines: entries.length,
        scopeLines: scope.length,
        scopeChars: scope.reduce((sum, other) => sum + other.text.length, 0),
      },
      row.text,
    );
  }

  private async destination(row: LearnedRow): Promise<MemoryDestination | null> {
    if (row.sparkId === null) return { kind: 'about_me' };
    const { rows } = await this.db.query<{ name: string }>(
      'SELECT name FROM teammates WHERE id = $1 AND workspace_id = $2',
      [row.sparkId, this.workspaceId],
    );
    const spark = rows[0];
    return spark ? { kind: 'spark', sparkId: row.sparkId, name: spark.name } : null;
  }

  private async admit(row: LearnedRow, reviewId: string): Promise<boolean> {
    const target = await this.destination(row);
    if (!target) return false;
    const operationId = newId();
    const { rowCount } = await this.db.query(
      `UPDATE memory_learned SET status = 'active', saved_at = $2, review_id = $3,
         operation_id = $4
       WHERE id = $1 AND status = 'candidate'`,
      [row.id, this.now, reviewId, operationId],
    );
    if (rowCount !== 1) return false;
    await insertReceipt(this.db, this.workspaceId, {
      operationId,
      inputHash: createHash('sha256')
        .update(JSON.stringify(['learned', row.sparkId, row.category, row.value]))
        .digest('hex'),
      target,
      outcome: 'added',
      reason: null,
      lineId: row.id,
      lineRevision: null,
      conversationId: null,
      runId: null,
    });
    row.status = 'active';
    await this.withdrawSuggestions(row);
    return true;
  }

  private async withdrawSuggestions(row: LearnedRow): Promise<void> {
    const { rows } = await this.db.query<{ id: string; body: string; body_key: string }>(
      `SELECT id, body, body_key FROM memory_suggestions
       WHERE workspace_id = $1 AND status = 'open' AND teammate_id IS NOT DISTINCT FROM $2`,
      [this.workspaceId, row.sparkId],
    );
    for (const suggestion of rows) {
      const preference = classifyPreference(suggestion.body);
      if (preference?.category !== row.category || preference.value !== row.value) continue;
      await this.db.query(
        `UPDATE memory_suggestions SET status = 'withdrawn', decided_at = $2 WHERE id = $1`,
        [suggestion.id, this.now],
      );
      this.known.open.delete(scopedKey(row.sparkId, suggestion.body_key));
    }
  }

  private async settle(row: LearnedRow): Promise<void> {
    if (row.status === 'active') {
      if (this.saved(row)) await pauseLearned(this.db, row, 'duplicate', this.now);
      else if (!qualifies(row.pointers, row.sparkId === null)) {
        await pauseLearned(this.db, row, 'unsupported', this.now);
      } else if (this.contradicted(row)) await pauseLearned(this.db, row, 'conflict', this.now);
      return;
    }
    if (row.status !== 'paused' || !row.pausedAt || !row.lastSupportedAt) return;
    if (row.lastSupportedAt > row.pausedAt && this.admissible(row)) {
      await resumeLearned(this.db, row);
    }
  }

  async reconcile(left: number, reviewId: string): Promise<number> {
    let admitted = 0;
    for (const row of this.rows.values()) {
      if (row.status !== 'candidate') {
        await this.settle(row);
        continue;
      }
      if (admitted >= left || !this.admissible(row)) continue;
      if (this.taken(row) || !this.room(row)) continue;
      if (await this.admit(row, reviewId)) admitted += 1;
    }
    return admitted;
  }
}

export async function startLearning(
  db: Queryable,
  workspaceId: string,
  now: Date,
  known: LearnKnown,
): Promise<Learning | null> {
  if (!(await memoryLearningEnabled(db, workspaceId))) return null;
  return new Pass(db, workspaceId, now, known, await learnedRows(db, workspaceId));
}
