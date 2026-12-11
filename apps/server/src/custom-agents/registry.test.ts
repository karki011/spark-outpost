import { describe, expect, it } from 'vitest';
import { acpRegistry, parseRegistry } from './registry.ts';

const ENTRY = {
  id: 'opencode',
  name: 'OpenCode',
  version: '2.5.1',
  authors: ['Anomaly'],
  distribution: {
    binary: {
      'darwin-aarch64': {
        archive: 'https://example.test/opencode.zip',
        cmd: './opencode',
        args: ['acp'],
        sha256: 'f'.repeat(64),
      },
    },
  },
};

const ok = (body: unknown) => Promise.resolve(new Response(JSON.stringify(body), { status: 200 }));

describe('ACP registry', () => {
  it('keeps the entries it understands and skips the rest', () => {
    const entries = parseRegistry({
      version: '1.0.0',
      agents: [ENTRY, { id: 'broken' }, { ...ENTRY, id: 'extra', unknownField: true }],
    });

    expect(entries.map((entry) => entry.id)).toEqual(['opencode', 'extra']);
  });

  it('fetches once a day and keeps the last good copy when a refresh fails', async () => {
    let now = 0;
    let calls = 0;
    let fail = false;
    const registry = acpRegistry({
      now: () => now,
      fetch: () => {
        calls += 1;
        return fail ? Promise.reject(new Error('offline')) : ok({ version: '1', agents: [ENTRY] });
      },
    });

    expect(await registry.entries()).toHaveLength(1);
    now = 60 * 60 * 1000;
    await registry.entries();
    expect(calls).toBe(1);

    now = 25 * 60 * 60 * 1000;
    fail = true;
    expect(await registry.entries()).toHaveLength(1);
    expect(calls).toBe(2);
  });

  it('says nothing is known when the first fetch fails', async () => {
    const registry = acpRegistry({
      fetch: () => Promise.resolve(new Response('nope', { status: 503 })),
    });

    expect(await registry.entries()).toBeNull();
  });

  it('waits an hour before trying again after a failed refresh', async () => {
    let now = 0;
    let calls = 0;
    const registry = acpRegistry({
      now: () => now,
      fetch: () => {
        calls += 1;
        return Promise.reject(new Error('offline'));
      },
    });

    expect(await registry.entries()).toBeNull();
    now = 30 * 60 * 1000;
    expect(await registry.entries()).toBeNull();
    expect(calls).toBe(1);
    now = 61 * 60 * 1000;
    await registry.entries();
    expect(calls).toBe(2);
  });

  it('stops reading an index over 4 MiB', async () => {
    const big = 'x'.repeat(5 * 1024 * 1024);
    const registry = acpRegistry({
      fetch: () => Promise.resolve(new Response(big, { status: 200 })),
    });

    expect(await registry.entries()).toBeNull();
  });
});
