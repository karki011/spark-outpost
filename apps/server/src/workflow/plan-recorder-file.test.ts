import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { readPlanFile } from './plan-recorder.ts';

let root: string;

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), 'spark-plan-file-'));
  await mkdir(join(root, '.spark', 'plans'), { recursive: true });
});

afterEach(async () => {
  await rm(root, { recursive: true, force: true });
});

describe('reading an edited plan file', () => {
  it('reads a plan file inside the project and nothing outside it', async () => {
    const plan = join(root, '.spark', 'plans', 'clock.md');
    await writeFile(plan, '\n# Final plan\n1. Ship\n');
    expect(await readPlanFile([root], plan)).toBe('# Final plan\n1. Ship');
    expect(await readPlanFile([join(root, 'other')], plan)).toBeNull();
    expect(await readPlanFile([root], '.spark/plans/clock.md')).toBeNull();
    expect(await readPlanFile([root], join(root, '.spark', 'plans', 'gone.md'))).toBeNull();
  });
});
