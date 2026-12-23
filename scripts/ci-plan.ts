import { execFileSync } from 'node:child_process';
import { appendFileSync, readdirSync } from 'node:fs';
import { SPEC_GROUPS, specFile } from '../tests/browser/spec-map.ts';
import { selectBrowserSpecs, specsImportingChanges } from './test-selection.ts';

const rowStyle = 'apps/web/src/conversations/chat-row.css';
const browserFile = /^tests\/browser\/[a-z0-9-]+\.spec\.ts$/;
const fakeHost =
  /^tests\/browser\/(calendar.*|browser-agent|island-ask-calendar|island-locked|island-recording|phone-pair-again|shot-order|sign-ins|sign-in-sites)\.spec\.ts$/;
const rowSpecs = [
  ...SPEC_GROUPS['sidebar-projects'],
  ...SPEC_GROUPS.threads,
  'boot-screen',
  'camp-nesting',
  'chat-find',
  'chat-ports',
  'chat-split',
  'chat',
  'cloud-chats-ui',
  'interrupted-turn',
  'native-terminal',
  'phone-context-bar',
  'plan-tab',
  'pr-follow-up',
  'shell-alerts',
  'titles',
].map(specFile);

export function ciPlan(
  changed: string[] | null,
  imports: string[],
  available: string[],
  enabled: boolean,
) {
  if (!available.length || available.some((file) => !browserFile.test(file)))
    throw new Error('Invalid browser spec inventory');
  const selection = changed && selectBrowserSpecs(changed, imports);
  const full = !selection || selection.all;
  const baseline = full ? available : selection.specs.filter((file) => available.includes(file));
  const eligible =
    !full &&
    changed?.includes(rowStyle) &&
    changed.every((file) => file === rowStyle || browserFile.test(file));
  const candidate = eligible
    ? selectBrowserSpecs(
        changed.filter((file) => file !== rowStyle),
        [...imports, ...rowSpecs],
      ).specs.filter((file) => available.includes(file))
    : null;
  const focused = Boolean(enabled && candidate);
  const picked = enabled && candidate ? candidate : baseline;
  const regular = picked.filter((file) => !file.endsWith('-perf.spec.ts'));
  const fake = picked.filter((file) => fakeHost.test(file));
  const count = Math.min(8, Math.ceil(regular.length / 12));
  const shards = Array.from({ length: count }, (_, i) => `${i + 1}/${count}`);
  if (fake.length) shards.push('fake-hosts');
  return { regular, fake, shards, focused, baseline, candidate };
}

function main() {
  const { EVENT, BASE_SHA, GITHUB_OUTPUT, GITHUB_STEP_SUMMARY, SPARK_CI_FOCUSED } = process.env;
  let changed: string[] | null = null;
  let imports: string[] = [];
  if (EVENT === 'pull_request') {
    if (!BASE_SHA || !/^[a-f0-9]{40}$/.test(BASE_SHA)) throw new Error('Missing PR base');
    const base = execFileSync('git', ['merge-base', BASE_SHA, 'HEAD'], { encoding: 'utf8' }).trim();
    changed = execFileSync('git', ['diff', '--no-renames', '--name-only', '-z', base, 'HEAD'], {
      encoding: 'utf8',
    })
      .split('\0')
      .filter(Boolean);
    if (!selectBrowserSpecs(changed).all) imports = specsImportingChanges(base);
  }
  const inventory = readdirSync('tests/browser')
    .filter((file) => file.endsWith('.spec.ts'))
    .map((file) => 'tests/browser/' + file);
  const { regular, fake, shards, focused, baseline, candidate } = ciPlan(
    changed,
    imports,
    inventory,
    SPARK_CI_FOCUSED === 'true',
  );
  const summary = [
    `Browser plan • ${regular.length} regular files, ${fake.length} fake-host files, ${shards.length} jobs. Focused checks • ${focused ? 'on' : 'off'}.`,
  ];
  if (candidate) {
    summary.push(
      `Sidebar comparison • ${baseline.length} baseline, ${candidate.length} proposed.`,
      'Removed files',
      ...baseline.filter((file) => !candidate.includes(file)),
      'Added files',
      ...candidate.filter((file) => !baseline.includes(file)),
    );
  }
  console.log(summary.join('\n'));
  if (GITHUB_STEP_SUMMARY) appendFileSync(GITHUB_STEP_SUMMARY, summary.join('\n\n') + '\n');
  if (GITHUB_OUTPUT)
    for (const [key, value] of Object.entries({
      regular,
      fake,
      shards,
      focused,
      browser: shards.length > 0,
    }))
      appendFileSync(GITHUB_OUTPUT, key + '=' + JSON.stringify(value) + '\n');
}
if (import.meta.main) main();
