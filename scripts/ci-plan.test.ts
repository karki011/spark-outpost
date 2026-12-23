import { readdirSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { ciPlan } from './ci-plan.ts';

const files = readdirSync('tests/browser')
  .filter((file) => file.endsWith('.spec.ts'))
  .map((file) => 'tests/browser/' + file);
const row = ['apps/web/src/conversations/chat-row.css', 'tests/browser/sidebar-attention.spec.ts'];
describe('CI plan', () => {
  it('keeps sidebar narrowing in comparison mode until enabled', () => {
    const shadow = ciPlan(row, [], files, false);
    const narrow = ciPlan(row, [], files, true);
    expect(shadow.focused).toBe(false);
    expect(shadow.regular).toContain('tests/browser/calendar-agents.spec.ts');
    expect(shadow.shards).toContain('fake-hosts');
    expect(narrow.focused).toBe(true);
    expect(narrow.regular).toEqual(shadow.candidate);
    expect(narrow.regular).toEqual(
      expect.arrayContaining([
        row[1],
        'tests/browser/plan-tab.spec.ts',
        'tests/browser/shell-alerts.spec.ts',
      ]),
    );
    expect(narrow.shards).not.toContain('fake-hosts');
  });
  it('keeps direct specs, their importers and required fake hosts', () => {
    const direct = 'tests/browser/island-locked.spec.ts';
    const importer = 'tests/browser/browser-agent.spec.ts';
    const plan = ciPlan([...row, direct], [importer], files, true);
    expect(plan.fake).toEqual(expect.arrayContaining([direct, importer]));
    expect(plan.shards.at(-1)).toBe('fake-hosts');
  });
  it('keeps full checks on mixed changes and ordinary PRs', () => {
    for (const path of [
      'apps/server/src/x.ts',
      'apps/web/src/conversations/other.css',
      'README.md',
      'pnpm-lock.yaml',
    ]) {
      expect(ciPlan([...row, path], [], files, true).focused).toBe(false);
    }
  });
  it('uses the full non-performance inventory for main, manual, shared and unknown app paths', () => {
    for (const paths of [
      null,
      ['scripts/ci-plan.ts'],
      ['tests/browser/spec-path-rules.ts'],
      ['apps/unmapped/file.ts'],
    ]) {
      const plan = ciPlan(paths, [], files, true);
      expect(plan.regular).toEqual(files.filter((file) => !file.endsWith('-perf.spec.ts')));
      expect(plan.shards).toHaveLength(9);
      expect(plan.focused).toBe(false);
    }
  });
  it('bounds small runs, handles removed specs and schedules no work for docs', () => {
    expect(ciPlan(['README.md'], [], files, true).shards).toEqual([]);
    const plan = ciPlan(['tests/browser/removed.spec.ts'], [], files, true);
    expect(plan.shards).toEqual(['1/1']);
    expect(plan.regular).not.toContain('tests/browser/removed.spec.ts');
    expect(() => ciPlan(null, [], [], false)).toThrow();
  });
});
