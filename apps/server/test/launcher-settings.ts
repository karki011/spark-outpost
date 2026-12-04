import { loadLauncherSettings, type LauncherSettings } from '../src/hosted/launcher/settings.ts';

export const LAUNCHER_TOKEN = 'launcher-token-0123456789abcdefghijkl';

export const LAUNCHER_ENV = {
  SPARK_LAUNCHER_SOCKET: '/run/spark-launcher/launcher.sock',
  SPARK_LAUNCHER_TOKEN: LAUNCHER_TOKEN,
  SPARK_RUN_IMAGE: 'spark-outpost-hosted',
  SPARK_RUN_MEMORY: '4g',
  SPARK_RUN_CPUS: '2',
  SPARK_RUN_PIDS: '1024',
  SPARK_RUN_NETWORK: 'spark-outpost-runs',
  SPARK_WORK_VOLUME: 'spark-outpost-hosted_work',
  SPARK_RUN_UID: '999',
  SPARK_RUN_GID: '999',
  SPARK_INSTALL: 'spark-outpost-hosted',
  SPARK_LAUNCHER_CLIENT_UID: '1000',
  SPARK_LAUNCHER_CLIENT_GID: '1000',
};

export function launcherSettings(overrides: Record<string, string> = {}): LauncherSettings {
  return loadLauncherSettings({ ...LAUNCHER_ENV, ...overrides });
}
