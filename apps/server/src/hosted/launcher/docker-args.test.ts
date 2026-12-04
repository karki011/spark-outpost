import { describe, expect, it } from 'vitest';
import { LAUNCHER_TOKEN, launcherSettings } from '../../../test/launcher-settings.ts';
import {
  containerName,
  createArgs,
  execArgs,
  inspectArgs,
  listArgs,
  logsArgs,
  prepareHomeArgs,
  prepareHomesRootArgs,
  removeArgs,
  runKeyOf,
  startArgs,
  stopArgs,
} from './docker-args.ts';
import { LauncherRefusal } from './requests.ts';

const settings = launcherSettings();
const ID = 'run-7';

function valuesAfter(args: string[], flag: string): string[] {
  return args.flatMap((arg, index) => (arg === flag ? [args[index + 1]!] : []));
}

function everyArgv(id: string): string[][] {
  return [
    prepareHomeArgs(settings, id),
    createArgs(settings, id),
    execArgs(settings, id),
    inspectArgs(settings, id),
    startArgs(settings, id),
    stopArgs(settings, id),
    removeArgs(settings, id),
    logsArgs(settings, id, 10),
    listArgs(settings),
  ];
}

describe('docker argv', () => {
  it('shapes the run container from the launcher’s own settings', () => {
    const args = createArgs(settings, ID);
    expect(args[0]).toBe('create');
    expect(valuesAfter(args, '--name')).toEqual([`spark-run.${ID}.spark-outpost-hosted`]);
    expect(args).toContain('--init');
    expect(args).toContain('--no-healthcheck');
    expect(valuesAfter(args, '--user')).toEqual(['999:999']);
    expect(valuesAfter(args, '--cap-drop')).toEqual(['ALL']);
    expect(args).not.toContain('--cap-add');
    expect(valuesAfter(args, '--security-opt')).toEqual(['no-new-privileges']);
    expect(valuesAfter(args, '--memory')).toEqual(['4g']);
    expect(valuesAfter(args, '--memory-swap')).toEqual(['4g']);
    expect(valuesAfter(args, '--cpus')).toEqual(['2']);
    expect(valuesAfter(args, '--pids-limit')).toEqual(['1024']);
    expect(valuesAfter(args, '--network')).toEqual(['spark-outpost-runs']);
    expect(valuesAfter(args, '--label')).toEqual([
      `spark.run=${ID}`,
      'spark.install=spark-outpost-hosted',
      `spark.run-key=${runKeyOf(settings, ID)}`,
    ]);
    expect(valuesAfter(args, '--entrypoint')).toEqual(['sleep']);
    expect(args.slice(-2)).toEqual(['spark-outpost-hosted', 'infinity']);
    for (const flag of [
      '--privileged',
      '-v',
      '--volume',
      '--pid',
      '--ipc',
      '--device',
      '--userns',
    ]) {
      expect(args).not.toContain(flag);
    }
  });

  it('mounts only the run’s own tree at its own path and its own home', () => {
    const mounts = valuesAfter(createArgs(settings, ID), '--mount');
    expect(mounts).toEqual([
      `type=volume,src=spark-outpost-hosted_work,dst=/work/trees/${ID},volume-subpath=trees/${ID}`,
      `type=volume,src=spark-outpost-hosted_work,dst=/home/spark-run,volume-subpath=homes/${ID}`,
    ]);
    const joined = createArgs(settings, ID).join(' ');
    for (const forbidden of ['/data', '/secrets', '/work/git', '/work/repos', 'docker.sock']) {
      expect(joined).not.toContain(forbidden);
    }
  });

  it('sets only the fixed home and temp folder in the container environment', () => {
    expect(valuesAfter(createArgs(settings, ID), '--env')).toEqual([
      'HOME=/home/spark-run',
      'TMPDIR=/home/spark-run/tmp',
    ]);
    expect(createArgs(settings, ID)).not.toContain('-e');
  });

  it('prepares only the run’s home folder, mounting only the homes folder', () => {
    const args = prepareHomeArgs(settings, ID);
    expect(valuesAfter(args, '--network')).toEqual(['none']);
    expect(valuesAfter(args, '--cap-add')).toEqual(['CHOWN', 'FOWNER']);
    expect(valuesAfter(args, '--mount')).toEqual([
      'type=volume,src=spark-outpost-hosted_work,dst=/homes,volume-subpath=homes',
    ]);
    expect(valuesAfter(args, '--entrypoint')).toEqual(['sh']);
    expect(args.slice(-4)).toEqual(['sh', `/homes/${ID}`, '999', '999']);
    expect(args.join(' ')).not.toContain('tmp');
    expect(args).not.toContain('--env');
  });

  it('checks the home is a real folder before changing it, never following a link', () => {
    const script = prepareHomeArgs(settings, ID).at(-5)!;
    expect(script).toContain('[ -L "$home" ]');
    expect(script).toContain('rm -f -- "$home"');
    expect(script).toContain('chown -h --');
    expect(script.indexOf('[ -L')).toBeLessThan(script.indexOf('chown'));
  });

  it('makes the homes folder once with the whole volume and refuses a link there', () => {
    const args = prepareHomesRootArgs(settings);
    expect(valuesAfter(args, '--mount')).toEqual([
      'type=volume,src=spark-outpost-hosted_work,dst=/work',
    ]);
    expect(valuesAfter(args, '--network')).toEqual(['none']);
    const script = args.at(-1)!;
    expect(script).toContain('[ -L "/work/homes" ]');
    expect(script).toContain('exit 3');
    expect(script).not.toMatch(/trees|\$1/);
  });

  it('runs every exec through the fixed wrapper with nothing from the caller', () => {
    expect(execArgs(settings, ID)).toEqual([
      'exec',
      '-i',
      containerName(settings, ID),
      'node',
      '--disable-warning=ExperimentalWarning',
      '/app/apps/server/src/hosted/launcher/run-exec.ts',
    ]);
  });

  it('derives a run key from the token and the run id without revealing the token', () => {
    expect(runKeyOf(settings, ID)).toMatch(/^[0-9a-f]{64}$/);
    expect(runKeyOf(settings, ID)).not.toBe(runKeyOf(settings, 'run-8'));
    expect(runKeyOf(launcherSettings({ SPARK_LAUNCHER_TOKEN: 'z'.repeat(40) }), ID)).not.toBe(
      runKeyOf(settings, ID),
    );
  });

  it('names containers so that no two install and run pairs collide', () => {
    const first = containerName(launcherSettings({ SPARK_INSTALL: 'team-blue' }), 'r1');
    const second = containerName(launcherSettings({ SPARK_INSTALL: 'team' }), 'blue-r1');
    expect(first).not.toBe(second);
    expect(containerName(launcherSettings({ SPARK_INSTALL: 'a.b' }), 'c')).toBe('spark-run.c.a.b');
  });

  it('never puts the token in any argv', () => {
    for (const args of everyArgv(ID)) expect(args.join('\0')).not.toContain(LAUNCHER_TOKEN);
  });

  it('never passes a run id as a bare argument that could read as a flag', () => {
    for (const args of everyArgv('-rm')) expect(args).not.toContain('-rm');
  });

  it('refuses malformed run ids before building argv', () => {
    for (const id of ['../x', 'a,dst=/data', 'a b', '']) {
      expect(() => createArgs(settings, id)).toThrow(LauncherRefusal);
      expect(() => prepareHomeArgs(settings, id)).toThrow(LauncherRefusal);
      expect(() => execArgs(settings, id)).toThrow(LauncherRefusal);
    }
  });

  it('lists only this install’s run containers', () => {
    expect(valuesAfter(listArgs(settings), '--filter')).toEqual([
      'label=spark.install=spark-outpost-hosted',
      'label=spark.run',
    ]);
  });
});
