import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { cliDelivery } from '@agentclientprotocol/claude-agent-acp/dist/claude-cli.js';
import { afterEach, describe, expect, it, vi } from 'vitest';

const adapterAgent = createRequire(import.meta.url).resolve(
  '@agentclientprotocol/claude-agent-acp/dist/v1/acp-agent.js',
);

function queryOptionsSource(): string {
  const source = readFileSync(adapterAgent, 'utf8');
  const start = source.indexOf('...cliDelivery(userProvidedOptions?.extraArgs),');
  expect(start).toBeGreaterThan(-1);
  return source.slice(start, source.indexOf('pathToClaudeCodeExecutable', start));
}

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("the Claude adapter's MCP server delivery", () => {
  it('sends both over stdin, even to a CLI Spark names, so Spark must ask for argv for an older one', () => {
    vi.stubEnv('CLAUDE_CODE_EXECUTABLE', '/usr/local/bin/claude');
    expect(cliDelivery(undefined)).toEqual({
      mcpServersDelivery: 'initialize',
      settingsDelivery: 'initialize',
    });
  });

  it("lets the client's own delivery options win over its choice", () => {
    const options = queryOptionsSource();
    expect(options.indexOf('...userProvidedOptions,')).toBeGreaterThan(0);
  });
});
