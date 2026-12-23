import { readdirSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { ciPlan } from './ci-plan.ts';

const files = readdirSync('tests/browser')
  .filter((file) => file.endsWith('.spec.ts'))
  .map((file) => 'tests/browser/' + file);
const row = ['apps/web/src/conversations/chat-row.css', 'tests/browser/sidebar-attention.spec.ts'];
describe('CI plan', () => {
  it('keeps the baseline conversation coverage', () => {
    const plan = ciPlan(row, [], files);
    expect(plan.regular).toContain(row[1]);
    expect(plan.fake).toContain('tests/browser/calendar-agents.spec.ts');
    expect(plan.shards).toContain('fake-hosts');
  });
  it('keeps direct specs, their importers and required fake hosts', () => {
    const direct = 'tests/browser/island-locked.spec.ts';
    const importer = 'tests/browser/browser-agent.spec.ts';
    const plan = ciPlan([...row, direct], [importer], files);
    expect(plan.fake).toEqual(expect.arrayContaining([direct, importer]));
    expect(plan.shards.at(-1)).toBe('fake-hosts');
  });
  it('uses the full non-performance inventory for main, manual, shared and unknown app paths', () => {
    for (const paths of [
      null,
      ['scripts/ci-plan.ts'],
      ['tests/browser/spec-path-rules.ts'],
      ['apps/unmapped/file.ts'],
    ]) {
      const plan = ciPlan(paths, [], files);
      expect(plan.regular).toEqual(files.filter((file) => !file.endsWith('-perf.spec.ts')));
      expect(plan.shards).toHaveLength(9);
    }
  });
  it('bounds small runs, handles removed specs and schedules no work for docs', () => {
    expect(ciPlan(['README.md'], [], files)).toMatchObject({ shards: ['none'], browser: false });
    const plan = ciPlan(['tests/browser/removed.spec.ts'], [], files);
    expect(plan.shards).toEqual(['1/1']);
    expect(plan.regular).not.toContain('tests/browser/removed.spec.ts');
    expect(() => ciPlan(null, [], [], false)).toThrow();
  });
});
