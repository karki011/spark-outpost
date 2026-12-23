import { setTimeout as delay } from 'node:timers/promises';
import { afterEach, describe, expect, it } from 'vitest';
import { CHANGED_INSTRUCTIONS_HEADING } from '../src/agents/acp/session-prompt.ts';
import { stopRun } from '../src/workflow/stop-run.ts';
import {
  finished,
  newChat,
  promptsOf,
  say,
  send,
  sessionsOf,
  startCompactionHarness,
  type CompactionHarness,
} from './compaction-support.ts';
import { eventually } from './support.ts';

let h: CompactionHarness;

afterEach(async () => {
  await h.stop();
});

async function wroteText(runId: string): Promise<void> {
  await eventually(async () => {
    const { rowCount } = await h.t.db.query(
      `SELECT 1 FROM run_events WHERE run_id = $1 AND type LIKE 'TEXT_MESSAGE%' LIMIT 1`,
      [runId],
    );
    return rowCount;
  }, 20_000);
}

describe('a compaction that ends as the user presses Stop', { timeout: 60_000 }, () => {
  it('still tells the agent its instructions again with the next message', async () => {
    h = await startCompactionHarness();
    const id = await newChat(h, 'hands-off');
    await say(h, id, 'Start');
    const runId = await send(h, id, 'Go on #compacting #untilstop');
    await wroteText(runId);
    await stopRun(h.t.db, runId);
    expect((await finished(h, runId)).status).toBe('cancelled');

    await say(h, id, 'Next');
    await say(h, id, 'After that');

    const sessions = await sessionsOf(h, id);
    expect(sessions).toHaveLength(1);
    const prompts = promptsOf(h, sessions[0]!.session_id);
    expect(prompts.at(-2)).toContain(CHANGED_INSTRUCTIONS_HEADING);
    expect(prompts.at(-2)).toContain('Next');
    expect(prompts.at(-1)).not.toContain(CHANGED_INSTRUCTIONS_HEADING);
  });
});

it('tells only the next message its instructions after a compaction between turns', async () => {
  h = await startCompactionHarness();
  const id = await newChat(h, 'hands-off');
  await say(h, id, 'Start');
  await say(h, id, 'Go on #compacting #afterturn');
  await delay(400);
  await say(h, id, 'Next');
  await say(h, id, 'After that');

  const sessions = await sessionsOf(h, id);
  expect(sessions).toHaveLength(1);
  const prompts = promptsOf(h, sessions[0]!.session_id);
  expect(prompts.at(-3)).not.toContain(CHANGED_INSTRUCTIONS_HEADING);
  expect(prompts.at(-2)).toContain(CHANGED_INSTRUCTIONS_HEADING);
  expect(prompts.at(-2)).toContain('Next');
  expect(prompts.at(-1)).not.toContain(CHANGED_INSTRUCTIONS_HEADING);
}, 60_000);
