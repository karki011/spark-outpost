import { execFileSync } from 'node:child_process';
import { appendFileSync, readdirSync } from 'node:fs';
import { selectBrowserSpecs, specsImportingChanges } from './test-selection.ts';

const browserFile = /^tests\/browser\/[a-z0-9-]+\.spec\.ts$/;
const fakeHost =
  /^tests\/browser\/(calendar.*|browser-agent|island-ask-calendar|island-locked|island-recording|phone-pair-again|shot-order|sign-ins|sign-in-sites)\.spec\.ts$/;

export function ciPlan(changed: string[] | null, imports: string[], available: string[]) {
  if (!available.length || available.some((file) => !browserFile.test(file)))
    throw new Error('Invalid browser spec inventory');
  const selection = changed && selectBrowserSpecs(changed, imports);
  const picked =
    !selection || selection.all
      ? available
      : selection.specs.filter((file) => available.includes(file));
  const regular = picked.filter((file) => !file.endsWith('-perf.spec.ts'));
  const fake = picked.filter((file) => fakeHost.test(file));
  const count = Math.min(8, Math.ceil(regular.length / 12));
  const shards = Array.from({ length: count }, (_, i) => `${i + 1}/${count}`);
  if (fake.length) shards.push('fake-hosts');
  return { regular, fake, shards: shards.length ? shards : ['none'], browser: shards.length > 0 };
}

function main() {
  const { EVENT, GITHUB_OUTPUT, GITHUB_STEP_SUMMARY } = process.env;
  let changed: string[] | null = null;
  let imports: string[] = [];
  if (EVENT === 'pull_request') {
    const base = execFileSync('git', ['rev-parse', '--verify', 'HEAD^1'], {
      encoding: 'utf8',
    }).trim();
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
  const plan = ciPlan(changed, imports, inventory);
  const summary = `Browser plan • ${plan.regular.length} regular files, ${plan.fake.length} fake-host files, ${plan.browser ? plan.shards.length : 0} jobs.`;
  console.log(summary);
  if (GITHUB_STEP_SUMMARY) appendFileSync(GITHUB_STEP_SUMMARY, summary + '\n');
  if (GITHUB_OUTPUT)
    for (const [key, value] of Object.entries(plan))
      appendFileSync(GITHUB_OUTPUT, key + '=' + JSON.stringify(value) + '\n');
}
if (import.meta.main) main();
