import { randomUUID } from 'node:crypto';
import { beforeEach, describe, expect, it } from 'vitest';
import { applyMemoryCommand } from '../src/memory/command.ts';
import { useCrewTools } from './spark-crew-harness.ts';

const PHRASE = 'lead reviews with the quince-zanzibar finding';

const crew = useCrewTools();

beforeEach(async () => {
  const { t, scout } = crew.state();
  const saved = await applyMemoryCommand(t.db, t.workspaceId, {
    operationId: randomUUID(),
    target: { kind: 'spark', sparkId: scout.id, expectedName: 'Scout' },
    text: PHRASE,
    origin: { conversationId: null },
  });
  expect(saved.outcome).toBe('added');
});

describe('what a Spark remembers and the crew tools', () => {
  it.each([
    ['spark_crew', {}],
    ['spark_crew', { spark: 'Scout' }],
    ['spark_sparks', {}],
  ])('never appears in %s %j', async (tool, args) => {
    const result = await crew.call(tool, args);

    expect(result.isError).toBe(false);
    expect(result.text).toContain('Scout');
    expect(`${result.text}${JSON.stringify(result.facts)}`).not.toContain('quince');
  });
});
