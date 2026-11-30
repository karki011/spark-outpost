import path from 'node:path';
import { parseArgs } from 'node:util';
import { buildWinSetup, testWinSetup } from './win-setup-bundle.ts';

const repoRoot = path.resolve(import.meta.dirname, '../../..');

const { values } = parseArgs({
  options: {
    test: { type: 'boolean', default: false },
    screenshots: { type: 'string', default: path.join(repoRoot, '.local/win-setup/screens') },
  },
});

try {
  if (values.test) {
    await testWinSetup(repoRoot, path.resolve(values.screenshots));
    console.log(`Setup window tests passed. Screens: ${path.resolve(values.screenshots)}`);
  }
  console.log(`Setup window: ${await buildWinSetup(repoRoot)}`);
} catch (error) {
  console.error((error as Error).message);
  process.exit(1);
}
