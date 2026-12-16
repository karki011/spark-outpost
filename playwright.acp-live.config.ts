import { defineConfig } from '@playwright/test';
import browser from './playwright.config.ts';
import { slot, TEST_DATABASE_URL } from './tests/browser/stub-config.ts';

if (
  !slot ||
  !TEST_DATABASE_URL ||
  new URL(TEST_DATABASE_URL).pathname !== `/spark_outpost_test_slot${slot}`
) {
  throw new Error(
    'Live ACP requires a nonzero SPARK_TEST_PORT_SLOT and a dedicated spark_outpost_test database.',
  );
}
if (!Array.isArray(browser.webServer)) throw new Error('Missing browser servers');
export default defineConfig({
  ...browser,
  testMatch: 'acp-protocol.spec.ts',
  metadata: { liveAcp: true },
  timeout: 180_000,
  use: { ...browser.use, trace: 'off' },
  webServer: browser.webServer.map((server) => {
    if (!server.env?.AGENT_RUNTIME) return server;
    const env = { ...server.env, AGENT_RUNTIME: 'acp', PATH: process.env.PATH ?? '' };
    for (const key of [
      'FAKE_ACP_AGENT',
      'CLAUDE_CONFIG_DIR',
      'ANTHROPIC_BASE_URL',
      'OPENAI_BASE_URL',
    ]) {
      Reflect.deleteProperty(env, key);
    }
    return { ...server, env };
  }),
});
