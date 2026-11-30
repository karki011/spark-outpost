import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { parseChangelog, stableVersion } from '../src/changelog/changelog.ts';
import { dmgUrl, type MacArch } from '../src/download/arch.ts';

const CHANGELOG = resolve(import.meta.dirname, '../../desktop/CHANGELOG.md');
const ARCHS: MacArch[] = ['arm64', 'x64'];

const version = stableVersion(parseChangelog(readFileSync(CHANGELOG, 'utf8')));
const urls = ARCHS.flatMap((arch) => [dmgUrl(arch, version), dmgUrl(arch)]);
const missing: string[] = [];
for (const url of urls) {
  const response = await fetch(url, { method: 'HEAD' });
  if (!response.ok) missing.push(`${response.status} ${url}`);
}
if (missing.length > 0) {
  console.error(
    `The site would link downloads that are not on the update feed yet. Upload ${version} with pnpm desktop:release --yes first:\n${missing.join('\n')}`,
  );
  process.exit(1);
}
console.log(`Downloads for stable ${version} and the newest beta are on the update feed.`);
