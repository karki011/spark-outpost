import { randomUUID } from 'node:crypto';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { listLines, replaceLines } from '../src/about-me/store.ts';
import { applyMemoryCommand, undoMemoryCommand } from '../src/memory/command.ts';
import { StaleSuggestionError } from '../src/memory/review/replace.ts';
import { acceptSuggestion } from '../src/memory/review/suggestions.ts';
import { editLineOf } from '../src/memory/line-store.ts';
import { sparkLines, sparkMemoryView } from '../src/memory/spark-lines.ts';
import { withTransaction } from '../src/persistence/db.ts';
import { seedTypedChat, seedWorld, type World } from './memory-preview-support.ts';
import { dayAt, review, suggestionsOn, waiting } from './memory-suggestions-support.ts';
import { createTestDb, type TestDb } from './support.ts';

let t: TestDb;
let w: World;

beforeEach(async () => {
  t = await createTestDb();
  w = await seedWorld(t.db, t.workspaceId);
  await suggestionsOn(t.db, t.workspaceId);
});

afterEach(async () => {
  await t.cleanup();
});

const OLD = 'Never use emoji';
const NEW = 'Always use emoji';

async function save(target: 'about_me' | 'spark', text: string) {
  return applyMemoryCommand(t.db, t.workspaceId, {
    operationId: randomUUID(),
    target:
      target === 'spark'
        ? { kind: 'spark', sparkId: w.juniper.id, expectedName: null }
        : { kind: 'about_me' },
    text,
    origin: { conversationId: null },
  });
}

async function suggested(target: 'about_me' | 'spark', typed = NEW) {
  const chat =
    target === 'spark'
      ? { workspaceId: t.workspaceId, sparkId: w.juniper.id }
      : { workspaceId: t.workspaceId };
  await seedTypedChat(t.db, chat, typed, dayAt(1));
  await review(t.db, t.workspaceId, dayAt(2));
  const [suggestion] = await waiting(t.db, t.workspaceId, dayAt(2));
  return suggestion!;
}

const accept = (id: string, input: { operationId?: string; lineId?: string; text?: string }) =>
  acceptSuggestion(
    t.db,
    t.workspaceId,
    id,
    { operationId: input.operationId ?? randomUUID(), lineId: input.lineId, text: input.text },
    dayAt(2),
  );

const aboutMeTexts = async () => (await listLines(t.db, t.workspaceId)).map((line) => line.text);
const sparkTexts = async () =>
  (await sparkMemoryView(t.db, t.workspaceId, w.juniper.id)).lines.map((line) => line.text);

describe('a suggestion that updates a saved line', () => {
  it('edits the About me line in place, and Undo puts the old words back', async () => {
    const saved = await save('about_me', OLD);
    const suggestion = await suggested('about_me');
    expect(suggestion.replaces).toEqual({ lineId: saved.lineId, text: OLD });

    const result = await accept(suggestion.id, { lineId: saved.lineId! });

    expect(result).toMatchObject({ outcome: 'updated', lineId: saved.lineId });
    expect(result!.undoUntil).not.toBeNull();
    expect(await aboutMeTexts()).toEqual([NEW]);
    expect(await waiting(t.db, t.workspaceId, dayAt(2))).toEqual([]);
    expect(await undoMemoryCommand(t.db, t.workspaceId, result!.operationId)).toMatchObject({
      outcome: 'undone',
    });
    expect(await aboutMeTexts()).toEqual([OLD]);
  });

  it('edits the Spark line in place with the edited words, and Undo restores it', async () => {
    const saved = await save('spark', OLD);
    const suggestion = await suggested('spark');
    expect(suggestion.replaces).toEqual({ lineId: saved.lineId, text: OLD });

    const result = await accept(suggestion.id, {
      lineId: saved.lineId!,
      text: 'Use emoji in chat replies',
    });

    expect(result).toMatchObject({ outcome: 'updated', lineId: saved.lineId });
    expect(await sparkTexts()).toEqual(['Use emoji in chat replies']);
    await undoMemoryCommand(t.db, t.workspaceId, result!.operationId);
    expect(await sparkTexts()).toEqual([OLD]);
  });

  it('refuses an accept that was not shown the line, or names another one', async () => {
    await save('about_me', OLD);
    const suggestion = await suggested('about_me');

    await expect(accept(suggestion.id, {})).rejects.toBeInstanceOf(StaleSuggestionError);
    await expect(accept(suggestion.id, { lineId: randomUUID() })).rejects.toBeInstanceOf(
      StaleSuggestionError,
    );
    expect(await aboutMeTexts()).toEqual([OLD]);
  });

  it('refuses an update once the line is gone, and adds nothing', async () => {
    const saved = await save('about_me', OLD);
    const suggestion = await suggested('about_me');
    await withTransaction(t.db, (client) =>
      replaceLines(client, t.workspaceId, ['Answer in French']),
    );

    await expect(accept(suggestion.id, { lineId: saved.lineId! })).rejects.toBeInstanceOf(
      StaleSuggestionError,
    );
    expect(await aboutMeTexts()).toEqual(['Answer in French']);
  });

  it('returns the first result when the same update is sent again', async () => {
    const saved = await save('about_me', OLD);
    const suggestion = await suggested('about_me');
    const operationId = randomUUID();

    const first = await accept(suggestion.id, { operationId, lineId: saved.lineId! });
    const again = await accept(suggestion.id, { operationId, lineId: saved.lineId! });

    expect(again).toEqual(first);
    expect(await aboutMeTexts()).toEqual([NEW]);
  });

  it('leaves a line edited after the update alone on Undo', async () => {
    const saved = await save('spark', OLD);
    const suggestion = await suggested('spark');
    const result = await accept(suggestion.id, { lineId: saved.lineId! });
    const [line] = (await sparkMemoryView(t.db, t.workspaceId, w.juniper.id)).lines;
    await withTransaction(t.db, (client) =>
      editLineOf(client, sparkLines(t.workspaceId, w.juniper.id), {
        lineId: line!.id,
        text: 'Use emoji sometimes',
        revision: line!.revision,
      }),
    );

    expect(await undoMemoryCommand(t.db, t.workspaceId, result!.operationId)).toMatchObject({
      outcome: 'changed',
    });
    expect(await sparkTexts()).toEqual(['Use emoji sometimes']);
  });

  it('updates the first matching line, the same one it showed', async () => {
    const first = await save('about_me', 'Use emoji');
    await save('about_me', OLD);
    const suggestion = await suggested('about_me');
    expect(suggestion.replaces?.lineId).toBe(first.lineId);

    const result = await accept(suggestion.id, { lineId: first.lineId! });

    expect(result).toMatchObject({ outcome: 'updated', lineId: first.lineId });
    expect(await aboutMeTexts()).toEqual([NEW, OLD]);
  });

  it('keeps the update on Undo when the old words no longer fit', async () => {
    const words =
      'write answers in plain words with short sentences and a summary first, then the details, then a list of open questions at the end of a long answer';
    const saved = await save('spark', `Never ${words}`);
    const suggestion = await suggested('spark', `Always ${words}`);
    const result = await accept(suggestion.id, { lineId: saved.lineId!, text: 'Answer briefly' });
    for (let n = 0; n < 7; n += 1) await save('spark', `${'plain words '.repeat(16)}line ${n}`);

    expect(await undoMemoryCommand(t.db, t.workspaceId, result!.operationId)).toMatchObject({
      outcome: 'changed',
    });
    expect((await sparkTexts())[0]).toBe('Answer briefly');
  });

  it('does not offer the replaced words again after the update', async () => {
    const saved = await save('about_me', OLD);
    const suggestion = await suggested('about_me');
    await accept(suggestion.id, { lineId: saved.lineId! });
    await seedTypedChat(t.db, { workspaceId: t.workspaceId }, OLD, dayAt(3));

    await review(t.db, t.workspaceId, dayAt(4));

    expect(await waiting(t.db, t.workspaceId, dayAt(4))).toEqual([]);
  });
});
