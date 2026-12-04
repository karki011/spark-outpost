import { chmodSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { launcherSettings } from '../../../test/launcher-settings.ts';
import { runContainers } from './containers.ts';
import { cliEnv, dockerCli } from './docker.ts';

let folder = '';
let hanging = '';

beforeAll(() => {
  folder = mkdtempSync(join(tmpdir(), 'sl-'));
  hanging = join(folder, 'docker');
  writeFileSync(hanging, '#!/bin/sh\nexec sleep 30\n');
  chmodSync(hanging, 0o755);
});

afterAll(() => rmSync(folder, { recursive: true, force: true }));

describe('docker CLI runner', () => {
  it('passes the CLI only its own fixed environment keys', () => {
    expect(
      cliEnv({
        PATH: '/bin',
        HOME: '/h',
        DOCKER_HOST: 'unix:///d',
        SECRET: 'x',
        NODE_OPTIONS: 'y',
      }),
    ).toEqual({ PATH: '/bin', HOME: '/h', DOCKER_HOST: 'unix:///d' });
  });

  it('kills a management call that hangs and reports a failure', async () => {
    const started = Date.now();
    const result = await dockerCli(hanging, process.env, 200).run(['container', 'inspect', 'x']);
    expect(result.code).not.toBe(0);
    expect(result.stderr).toMatch(/timed out/);
    expect(Date.now() - started).toBeLessThan(5_000);
  });

  it('lets the per-run queue move on after a call times out', async () => {
    const containers = runContainers(launcherSettings(), dockerCli(hanging, process.env, 200));
    const started = Date.now();
    await expect(containers.stop('r1')).rejects.toMatchObject({ status: 502 });
    await expect(containers.remove('r1')).rejects.toMatchObject({ status: 502 });
    expect(Date.now() - started).toBeLessThan(5_000);
  });
});
