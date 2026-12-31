import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import {
  checkPlaceForms,
  countPlaceForms,
  onlyLowered,
  placeFormTotals,
  type PlaceFormCounts,
} from './place-forms.ts';
import { checkSource } from './source-rules.ts';

const HANDWRITTEN = /\.(ts|tsx|js|mjs|css|sql|sh|html)$/;
const EXCLUDED = /^(docs\/design\/|.*node_modules\/|.*dist\/|pnpm-lock\.yaml$)/;

const files = execFileSync('git', ['ls-files', '--cached', '--others', '--exclude-standard'], {
  encoding: 'utf8',
})
  .split('\n')
  .filter((file) => HANDWRITTEN.test(file) && !EXCLUDED.test(file) && existsSync(file));

const PLACE_BASELINE = 'scripts/place-forms-baseline.json';
const sources = new Map(files.map((file) => [file, readFileSync(file, 'utf8')]));
const allowed = JSON.parse(readFileSync(PLACE_BASELINE, 'utf8')) as PlaceFormCounts;
const places = countPlaceForms(sources);

if (process.argv.includes('--lower-places') && onlyLowered(places, allowed)) {
  writeFileSync(PLACE_BASELINE, `${JSON.stringify(places, null, 2)}\n`);
  console.log(`Place baseline lowered: ${JSON.stringify(placeFormTotals(places))}`);
  process.exit(0);
}

const violations = [
  ...files.flatMap((file) => checkSource(file, sources.get(file) ?? '')),
  ...checkPlaceForms(sources, allowed),
];

if (violations.length > 0) {
  for (const violation of violations) {
    console.error(`${violation.file}:${violation.line} ${violation.message}`);
  }
  console.error(`\n${violations.length} source rule violation(s). See AGENTS.md.`);
  process.exit(1);
}
console.log(`Source rules passed for ${files.length} files.`);
console.log(`Place-unaware forms left: ${JSON.stringify(placeFormTotals(places))}`);
