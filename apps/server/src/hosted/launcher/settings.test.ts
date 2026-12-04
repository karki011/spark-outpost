import { describe, expect, it } from 'vitest';
import { LAUNCHER_ENV, LAUNCHER_TOKEN as TOKEN } from '../../../test/launcher-settings.ts';
import { DEFAULT_WRAPPER, loadLauncherSettings } from './settings.ts';

describe('launcher settings', () => {
  it('loads every setting', () => {
    expect(loadLauncherSettings(LAUNCHER_ENV)).toEqual({
      socket: '/run/spark-launcher/launcher.sock',
      token: TOKEN,
      image: 'spark-outpost-hosted',
      memory: '4g',
      cpus: '2',
      pids: 1024,
      network: 'spark-outpost-runs',
      workVolume: 'spark-outpost-hosted_work',
      uid: 999,
      gid: 999,
      install: 'spark-outpost-hosted',
      wrapper: DEFAULT_WRAPPER,
      clientUid: 1000,
      clientGid: 1000,
    });
  });

  it('refuses a short token, naming the setting and never the value', () => {
    const short = 'short-secret-value';
    let message = '';
    try {
      loadLauncherSettings({ ...LAUNCHER_ENV, SPARK_LAUNCHER_TOKEN: short });
    } catch (error) {
      message = (error as Error).message;
    }
    expect(message).toMatch(/SPARK_LAUNCHER_TOKEN/);
    expect(message).not.toContain(short);
    expect(() =>
      loadLauncherSettings({ ...LAUNCHER_ENV, SPARK_LAUNCHER_TOKEN: undefined }),
    ).toThrow(/SPARK_LAUNCHER_TOKEN/);
    expect(() =>
      loadLauncherSettings({ ...LAUNCHER_ENV, SPARK_LAUNCHER_TOKEN: `${'x'.repeat(31)} y` }),
    ).toThrow(/SPARK_LAUNCHER_TOKEN/);
  });

  it.each([
    ['SPARK_LAUNCHER_SOCKET', 'relative.sock'],
    ['SPARK_RUN_IMAGE', 'Image With Spaces'],
    ['SPARK_RUN_MEMORY', '0g'],
    ['SPARK_RUN_MEMORY', '4'],
    ['SPARK_RUN_CPUS', '0'],
    ['SPARK_RUN_CPUS', 'two'],
    ['SPARK_RUN_PIDS', '-1'],
    ['SPARK_RUN_NETWORK', 'host;rm'],
    ['SPARK_WORK_VOLUME', '/var/lib'],
    ['SPARK_RUN_UID', '0'],
    ['SPARK_RUN_GID', '0'],
    ['SPARK_INSTALL', 'Upper'],
    ['SPARK_RUN_WRAPPER', 'relative.ts'],
    ['SPARK_LAUNCHER_CLIENT_UID', '-1'],
    ['SPARK_LAUNCHER_CLIENT_GID', 'node'],
  ])('refuses %s=%j', (key, value) => {
    expect(() => loadLauncherSettings({ ...LAUNCHER_ENV, [key]: value })).toThrow(new RegExp(key));
  });

  it('refuses each missing setting by name', () => {
    for (const key of Object.keys(LAUNCHER_ENV)) {
      expect(() => loadLauncherSettings({ ...LAUNCHER_ENV, [key]: undefined })).toThrow(
        new RegExp(key),
      );
    }
  });
});
