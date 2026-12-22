import { describe, expect, it, vi } from 'vitest';
import type { CachedRegistry } from '../persistence/acp-registry-cache.ts';
import { acpRegistry, parseRegistry, type RegistryCache } from './registry.ts';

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

const HOUR = 60 * 60 * 1000;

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

  it('stops reading a valid index once it passes 4 MiB', async () => {
    const chunk = new TextEncoder().encode('{},'.repeat(64 * 1024));
    let sent = 0;
    let cancelled = false;
    const body = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(new TextEncoder().encode('{"version":"1","agents":['));
      },
      pull(controller) {
        if (sent > 6 * 1024 * 1024) {
          controller.enqueue(new TextEncoder().encode('{}]}'));
          controller.close();
          return;
        }
        sent += chunk.byteLength;
        controller.enqueue(chunk);
      },
      cancel() {
        cancelled = true;
      },
    });
    const registry = acpRegistry({
      fetch: () => Promise.resolve(new Response(body, { status: 200 })),
    });

    expect(await registry.entries()).toBeNull();
    expect(cancelled).toBe(true);
    expect(sent).toBeLessThan(5 * 1024 * 1024);
  });

  it('says when its copy is old, and skips the wait only when asked to try again', async () => {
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
    expect(await registry.snapshot()).toMatchObject({ stale: false, fetchedAt: new Date(0) });
    await registry.snapshot({ retry: true });
    expect(calls).toBe(1);

    now = 25 * HOUR;
    fail = true;
    expect(await registry.snapshot()).toMatchObject({ stale: true, fetchedAt: new Date(0) });
    await registry.snapshot();
    expect(calls).toBe(2);
    fail = false;
    expect(await registry.snapshot({ retry: true })).toMatchObject({ stale: false });
    expect(calls).toBe(3);
  });

  it('shares one request between simultaneous readers', async () => {
    let calls = 0;
    const registry = acpRegistry({
      fetch: () => {
        calls += 1;
        return ok({ version: '1', agents: [ENTRY] });
      },
    });

    await Promise.all([registry.snapshot(), registry.entries(), registry.snapshot()]);
    expect(calls).toBe(1);
  });

  it('starts again from the saved copy without a request until it is a day old', async () => {
    let calls = 0;
    let saved: CachedRegistry | null = null;
    let now = 0;
    const cache: RegistryCache = {
      load: async () => saved,
      save: async (_url, cached) => {
        saved = cached;
      },
    };
    const started = () =>
      acpRegistry({
        cache,
        now: () => now,
        fetch: () => {
          calls += 1;
          return ok({ version: '1', agents: [ENTRY] });
        },
      });

    await started().snapshot();
    now = 23 * HOUR;
    expect(await started().entries()).toHaveLength(1);
    expect(calls).toBe(1);
    now = 24 * HOUR;
    await started().entries();
    expect(calls).toBe(2);
  });

  it('still works when its saved copy cannot be read or written', async () => {
    const quiet = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const broken = () => Promise.reject(new Error('no database'));
    const registry = acpRegistry({
      cache: { load: broken, save: broken },
      fetch: () => ok({ version: '1', agents: [ENTRY] }),
    });

    expect(await registry.entries()).toHaveLength(1);
    quiet.mockRestore();
  });
});
