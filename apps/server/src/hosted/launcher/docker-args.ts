import { createHmac } from 'node:crypto';
import { runIdOf, runTreeOf } from './requests.ts';
import type { LauncherSettings } from './settings.ts';

export const RUN_LABEL = 'spark.run';
export const INSTALL_LABEL = 'spark.install';
export const RUN_KEY_LABEL = 'spark.run-key';
export const RESERVED_LABELS = [RUN_LABEL, INSTALL_LABEL, RUN_KEY_LABEL] as const;
export const RUN_HOME = '/home/spark-run';

export function runKeyOf(settings: LauncherSettings, id: string): string {
  return createHmac('sha256', settings.token).update(runIdOf(id), 'utf8').digest('hex');
}

export function containerName(settings: LauncherSettings, id: string): string {
  return `spark-run.${runIdOf(id)}.${settings.install}`;
}

function volumeMount(settings: LauncherSettings, destination: string, subpath: string): string {
  return `type=volume,src=${settings.workVolume},dst=${destination},volume-subpath=${subpath}`;
}

const WORK_ROOT = '/work';
const HOMES_MOUNT = '/homes';
const notAFolder = (path: string) =>
  `[ -L "${path}" ] || { [ -e "${path}" ] && [ ! -d "${path}" ]; }`;
const HOMES_ROOT_SCRIPT = [
  'set -e',
  `if ${notAFolder('/work/homes')}; then echo 'homes in the work volume is not a folder' >&2; exit 3; fi`,
  'mkdir -p /work/homes',
  'chown 0:0 /work/homes',
  'chmod 755 /work/homes',
].join('\n');
const HOME_SCRIPT = [
  'set -e',
  'home="$1"',
  `if ${notAFolder('$home')}; then rm -f -- "$home"; fi`,
  'mkdir -p -- "$home"',
  'chown -h -- "$2:$3" "$home"',
  'chmod 700 -- "$home"',
].join('\n');

function rootStep(settings: LauncherSettings, capabilities: string[], mount: string): string[] {
  return [
    'run',
    '--rm',
    '--network',
    'none',
    '--user',
    '0:0',
    '--cap-drop',
    'ALL',
    ...capabilities.flatMap((capability) => ['--cap-add', capability]),
    '--security-opt',
    'no-new-privileges',
    '--label',
    `${INSTALL_LABEL}=${settings.install}`,
    '--mount',
    mount,
    '--entrypoint',
    'sh',
    settings.image,
    '-c',
  ];
}

export function prepareHomesRootArgs(settings: LauncherSettings): string[] {
  return [
    ...rootStep(
      settings,
      ['CHOWN', 'DAC_OVERRIDE', 'FOWNER'],
      `type=volume,src=${settings.workVolume},dst=${WORK_ROOT}`,
    ),
    HOMES_ROOT_SCRIPT,
  ];
}

export function prepareHomeArgs(settings: LauncherSettings, id: string): string[] {
  return [
    ...rootStep(settings, ['CHOWN', 'FOWNER'], volumeMount(settings, HOMES_MOUNT, 'homes')),
    HOME_SCRIPT,
    'sh',
    `${HOMES_MOUNT}/${runIdOf(id)}`,
    String(settings.uid),
    String(settings.gid),
  ];
}

export function createArgs(settings: LauncherSettings, id: string): string[] {
  const tree = runTreeOf(id);
  return [
    'create',
    '--name',
    containerName(settings, id),
    '--init',
    '--no-healthcheck',
    '--restart',
    'no',
    '--user',
    `${settings.uid}:${settings.gid}`,
    '--cap-drop',
    'ALL',
    '--security-opt',
    'no-new-privileges',
    '--memory',
    settings.memory,
    '--memory-swap',
    settings.memory,
    '--cpus',
    settings.cpus,
    '--pids-limit',
    String(settings.pids),
    '--network',
    settings.network,
    '--label',
    `${RUN_LABEL}=${id}`,
    '--label',
    `${INSTALL_LABEL}=${settings.install}`,
    '--label',
    `${RUN_KEY_LABEL}=${runKeyOf(settings, id)}`,
    '--mount',
    volumeMount(settings, tree, `trees/${id}`),
    '--mount',
    volumeMount(settings, RUN_HOME, `homes/${id}`),
    '--env',
    `HOME=${RUN_HOME}`,
    '--env',
    `TMPDIR=${RUN_HOME}/tmp`,
    '--workdir',
    tree,
    '--entrypoint',
    'sleep',
    settings.image,
    'infinity',
  ];
}

export function execArgs(settings: LauncherSettings, id: string): string[] {
  return [
    'exec',
    '-i',
    containerName(settings, id),
    'node',
    '--disable-warning=ExperimentalWarning',
    settings.wrapper,
  ];
}

export function inspectArgs(settings: LauncherSettings, id: string): string[] {
  return ['container', 'inspect', '--format', '{{json .}}', containerName(settings, id)];
}

export function imageLabelsArgs(settings: LauncherSettings): string[] {
  return ['image', 'inspect', '--format', '{{json .Config.Labels}}', settings.image];
}

export function startArgs(settings: LauncherSettings, id: string): string[] {
  return ['start', containerName(settings, id)];
}

export function stopArgs(settings: LauncherSettings, id: string): string[] {
  return ['stop', containerName(settings, id)];
}

export function removeArgs(settings: LauncherSettings, id: string): string[] {
  return ['rm', '--force', containerName(settings, id)];
}

export function logsArgs(settings: LauncherSettings, id: string, tail: number): string[] {
  return ['logs', '--tail', String(tail), containerName(settings, id)];
}

export function listArgs(settings: LauncherSettings): string[] {
  return [
    'ps',
    '--all',
    '--no-trunc',
    '--filter',
    `label=${INSTALL_LABEL}=${settings.install}`,
    '--filter',
    `label=${RUN_LABEL}`,
    '--format',
    '{{json .}}',
  ];
}

export function statsArgs(names: readonly string[]): string[] {
  return ['stats', '--no-stream', '--format', '{{json .}}', ...names];
}

export const VERSION_ARGS = ['version', '--format', '{{.Server.APIVersion}}'];
