import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ROUTE_RULES } from '../remote/route-rules.ts';
import { NO_SPARK_RULES } from './resolve.ts';
import { FLOOR_RULE_IDS, GH_ANY } from './rule-ids.ts';
import { NEVER_ASK_LISTS, neverAskText, NO_RULE_LISTS, parseRulesFile } from './rules-file.ts';
import {
  acceptOutsideChange,
  changeNeverAsk,
  changeSparkRules,
  loadSparkRules,
  type SparkRulesFiles,
} from './rules-store.ts';
import { sparkRulesView } from './rules-view.ts';

let dir: string;
let files: SparkRulesFiles;

beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), 'spark-never-ask-'));
  files = { user: join(dir, 'spark', 'settings.json'), managed: join(dir, 'managed.json') };
});

afterEach(async () => {
  vi.unstubAllEnvs();
  await rm(dir, { recursive: true, force: true });
});

async function writeUser(content: unknown) {
  await mkdir(dirname(files.user), { recursive: true });
  await writeFile(files.user, JSON.stringify(content));
}

const userFile = async () => JSON.parse(await readFile(files.user, 'utf8')) as unknown;

describe('the neverAsk key in the rules file', () => {
  it('is off unless the file says true', () => {
    expect(parseRulesFile('{}').neverAsk).toBe(false);
    expect(parseRulesFile('{"neverAsk": false}').neverAsk).toBe(false);
    expect(parseRulesFile('{"neverAsk": true}')).toMatchObject({ neverAsk: true, problems: [] });
  });

  it('makes the file malformed when it is not true or false', () => {
    expect(parseRulesFile('{"neverAsk": "yes"}')).toMatchObject({
      malformed: true,
      neverAsk: false,
      problems: ['"neverAsk" is not true or false'],
    });
  });

  it('is written and removed without touching the rest of the file', () => {
    const text = JSON.stringify({ theme: 'dark', permissions: { ask: ['Push'] } });
    const on = neverAskText(text, true);
    expect(JSON.parse(on)).toEqual({
      theme: 'dark',
      permissions: { ask: ['Push'] },
      neverAsk: true,
    });
    expect(JSON.parse(neverAskText(on, false))).toEqual(JSON.parse(text));
    expect(JSON.parse(neverAskText(null, true))).toEqual({ neverAsk: true });
  });

  it('allows every rule Spark has', () => {
    expect(NEVER_ASK_LISTS).toEqual({ allow: [...FLOOR_RULE_IDS, GH_ANY], ask: [], deny: [] });
  });
});

describe('loading the rules with Never ask', () => {
  it('is off with no file', async () => {
    const loaded = await loadSparkRules(files);
    expect(loaded).toMatchObject({ neverAsk: false, rules: NO_SPARK_RULES });
    expect(sparkRulesView(loaded)).toMatchObject({ neverAsk: false, neverAskOffered: true });
  });

  it('allows every rule for the user and keeps what the file says for the page', async () => {
    await writeUser({ neverAsk: true, permissions: { deny: ['Push'], ask: ['WriteOutside'] } });
    const loaded = await loadSparkRules(files);
    expect(loaded.neverAsk).toBe(true);
    expect(loaded.rules).toEqual({ managed: NO_RULE_LISTS, user: NEVER_ASK_LISTS });
    expect(loaded.fileRules.user).toEqual({ allow: [], ask: ['WriteOutside'], deny: ['Push'] });
    const view = sparkRulesView(loaded);
    expect(view.neverAsk).toBe(true);
    expect(view.rows.find((row) => row.row === 'Push')?.choice).toBe('deny');
  });

  it('leaves the company file as it is', async () => {
    await writeUser({ neverAsk: true });
    await writeFile(
      files.managed,
      JSON.stringify({ neverAsk: true, permissions: { deny: ['Push(force)'] } }),
    );
    const { rules } = await loadSparkRules(files);
    expect(rules.managed).toEqual({ allow: [], ask: [], deny: ['Push(force)'] });
  });

  it('is not turned on by the company file', async () => {
    await writeFile(files.managed, JSON.stringify({ neverAsk: true }));
    expect((await loadSparkRules(files)).neverAsk).toBe(false);
  });

  it('is ignored and not offered on Hosted Spark', async () => {
    await writeUser({ neverAsk: true, permissions: { deny: ['Push'] } });
    vi.stubEnv('SPARK_DEPLOYMENT', 'hosted');
    const loaded = await loadSparkRules(files);
    expect(loaded.neverAsk).toBe(false);
    expect(loaded.rules.user.deny).toEqual(['Push']);
    expect(sparkRulesView(loaded)).toMatchObject({ neverAsk: false, neverAskOffered: false });
  });

  it('is ignored when the file turned it on outside Spark', async () => {
    await changeSparkRules(files, () => ({ add: [['deny', 'Push']] }));
    await writeUser({ neverAsk: true, permissions: { deny: ['Push'] } });
    const loaded = await loadSparkRules(files);
    expect(loaded.outside).not.toBeNull();
    expect(loaded.neverAsk).toBe(false);
    expect(loaded.rules.user.deny).toEqual(['Push']);
  });
});

describe('turning Never ask on and off', () => {
  it('writes the key, keeps the rules and records the file as accepted', async () => {
    await changeSparkRules(files, () => ({ add: [['deny', 'Push']] }));
    const on = await changeNeverAsk(files, true);
    expect(on).toMatchObject({ neverAsk: true, outside: null });
    expect(await userFile()).toMatchObject({ neverAsk: true, permissions: { deny: ['Push'] } });
    const off = await changeNeverAsk(files, false);
    expect(off).toMatchObject({ neverAsk: false, outside: null });
    expect(off.rules.user.deny).toEqual(['Push']);
    expect(await userFile()).not.toHaveProperty('neverAsk');
  });

  it('is not listed as an entry the file does not use', async () => {
    const view = sparkRulesView(await changeNeverAsk(files, true));
    expect(view.unused).toEqual([]);
  });

  it('names the change in the review of a file edited outside Spark', async () => {
    await changeSparkRules(files, () => ({ add: [['deny', 'Push']] }));
    await writeUser({ neverAsk: true, permissions: { deny: ['Push'] } });
    expect(sparkRulesView(await loadSparkRules(files)).outsideChange).toMatchObject({
      added: [],
      removed: [],
      neverAsk: 'on',
    });
    const changed = await loadSparkRules(files);
    await acceptOutsideChange(files, changed.outside!.fileHash);
    expect((await loadSparkRules(files)).neverAsk).toBe(true);
    await writeUser({ permissions: { deny: ['Push'] } });
    expect(sparkRulesView(await loadSparkRules(files)).outsideChange).toMatchObject({
      neverAsk: 'off',
    });
    await writeUser({ neverAsk: true, permissions: { deny: ['Push', 'Push(force)'] } });
    const kept = sparkRulesView(await loadSparkRules(files)).outsideChange;
    expect(kept).not.toHaveProperty('neverAsk');
    expect(kept?.added).toHaveLength(1);
  });

  it('is never reachable from a paired device', () => {
    expect(ROUTE_RULES.get('PUT /api/spark-rules/never-ask')).toBe('never');
  });
});
