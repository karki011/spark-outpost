import { describe, expect, it } from 'vitest';
import { launcherSettings } from '../../../test/launcher-settings.ts';
import { checkRunImage, imageLabelProblem, ownedBy } from './containers.ts';
import { runKeyOf } from './docker-args.ts';
import type { DockerRunner } from './docker.ts';

const settings = launcherSettings();

function imageWith(labels: Record<string, string> | null, code = 0): DockerRunner {
  return {
    run: async () => ({ code, stdout: JSON.stringify(labels), stderr: '' }),
    spawn: () => {
      throw new Error('not used');
    },
  };
}

describe('run image labels', () => {
  it('accepts an image with no launcher labels', async () => {
    expect(imageLabelProblem(null)).toBeNull();
    expect(imageLabelProblem({ maintainer: 'x' })).toBeNull();
    await expect(checkRunImage(imageWith({ maintainer: 'x' }), settings)).resolves.toBeUndefined();
  });

  it.each(['spark.run', 'spark.install', 'spark.run-key'])(
    'refuses an image carrying %s, naming the label',
    async (key) => {
      expect(imageLabelProblem({ [key]: '' })).toContain(key);
      await expect(checkRunImage(imageWith({ [key]: 'x' }), settings)).rejects.toThrow(key);
    },
  );

  it('refuses to start when the image cannot be inspected', async () => {
    await expect(checkRunImage(imageWith(null, 1), settings)).rejects.toThrow(/SPARK_RUN_IMAGE/);
  });
});

describe('container ownership', () => {
  const owned = {
    'spark.run': 'r1',
    'spark.install': 'spark-outpost-hosted',
    'spark.run-key': runKeyOf(settings, 'r1'),
  };

  it('needs the run, the install and the run key', () => {
    expect(ownedBy(settings, 'r1', owned)).toBe(true);
    expect(ownedBy(settings, 'r1', { ...owned, 'spark.run-key': '' })).toBe(false);
    expect(ownedBy(settings, 'r2', { ...owned, 'spark.run': 'r2' })).toBe(false);
    expect(ownedBy(launcherSettings({ SPARK_LAUNCHER_TOKEN: 'q'.repeat(40) }), 'r1', owned)).toBe(
      false,
    );
  });
});
