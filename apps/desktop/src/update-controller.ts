import type { InstallResult, UpdateChannel, UpdateStatus } from '@spark-outpost/contracts';
import type { UpdatePrefs } from './update-prefs.ts';
import {
  INSTALL_STALL_TIMEOUT_MS,
  INSTALL_STALLED_MESSAGE,
  installDecision,
  updateErrorMessage,
  QUIT_RECHECK_TIMEOUT_MS,
  reduceUpdate,
  RESTART_RECHECK_TIMEOUT_MS,
  RUNS_RECHECK_MS,
  updaterChannel,
  type UpdateEvent,
} from './update-state.ts';

const QUIT_HANDOFF_TIMEOUT_MS = 60_000;

export interface DriverSettings {
  channel: 'latest' | 'beta';
  allowPrerelease: boolean;
}

export interface UpdateDriver {
  configure(settings: DriverSettings): void;
  check(): Promise<string | null>;
  download(): Promise<void>;
  install(relaunch: boolean): void;
}

export type Emit = (event: UpdateEvent) => void;

export interface ControllerOptions {
  initial: UpdateStatus;
  prefs: UpdatePrefs;
  savePrefs: (prefs: UpdatePrefs) => Promise<void>;
  skippedVersion: string | null;
  activeRuns: () => Promise<number | null>;
  onChange: (status: UpdateStatus) => void;
  quit: () => void;
  log: (line: string) => void;
  later?: (run: () => void, ms: number) => () => void;
}

export interface UpdateController {
  status(): UpdateStatus;
  check(): Promise<UpdateStatus>;
  cancelRestart(): boolean;
  requestInstall(): Promise<InstallResult>;
  setChannel(channel: UpdateChannel): Promise<UpdateStatus>;
  setAutoDownload(on: boolean): Promise<UpdateStatus>;
  takeOverQuit(): boolean;
  dispose(): void;
}

function errorText(error: unknown): string {
  return updateErrorMessage(error instanceof Error ? error.message : String(error));
}

function defaultLater(run: () => void, ms: number): () => void {
  const timer = setTimeout(run, ms);
  timer.unref();
  return () => clearTimeout(timer);
}

function driverSettings(channel: UpdateChannel): DriverSettings {
  return { channel: updaterChannel(channel), allowPrerelease: channel === 'beta' };
}

export function createUpdateController(
  makeDriver: (emit: Emit) => UpdateDriver | null,
  options: ControllerOptions,
): UpdateController {
  const later = options.later ?? defaultLater;
  let status = options.initial;
  let prefs = options.prefs;
  let quitting = false;
  let restartGeneration = 0;
  let cancelRecheck: (() => void) | null = null;
  let cancelStallWatch: (() => void) | null = null;

  const stopStallWatch = () => {
    cancelStallWatch?.();
    cancelStallWatch = null;
  };

  const apply: Emit = (event) => {
    const before = status;
    status = reduceUpdate(status, event);
    if (status.phase !== before.phase) {
      const version = status.availableVersion ? ` ${status.availableVersion}` : '';
      options.log(`Update ${status.phase}${version}.`);
    }
    options.onChange(status);
    if (event.type === 'downloaded' && status.installRequested) void tryInstall(true);
    if (event.type === 'error' && quitting) options.quit();
  };

  const driver = makeDriver(apply);
  driver?.configure(driverSettings(prefs.channel));

  const download = async () => {
    if (!driver || !status.availableVersion) return;
    apply({ type: 'download-started', version: status.availableVersion });
    try {
      await driver.download();
    } catch (error) {
      apply({ type: 'error', message: errorText(error) });
    }
  };

  const reportStall = () => {
    cancelStallWatch = null;
    if (quitting || status.phase !== 'installing') return;
    const seconds = INSTALL_STALL_TIMEOUT_MS / 1000;
    options.log(
      `Update install stalled: the app was still running ${seconds} s after the install started. Back to ready.`,
    );
    apply({ type: 'error', message: INSTALL_STALLED_MESSAGE });
  };

  const within = <T>(work: Promise<T>, ms: number): Promise<T | null> =>
    new Promise((resolve) => {
      const cancel = later(() => resolve(null), ms);
      const settle = (value: T | null) => {
        cancel();
        resolve(value);
      };
      work.then(settle, () => settle(null));
    });

  const versionToGetInstead = async (feed: UpdateDriver, timeoutMs: number) => {
    const found = await within(feed.check(), timeoutMs);
    if (!found || found === status.availableVersion || found === options.skippedVersion) {
      return null;
    }
    return found;
  };

  const getInstead = (version: string): InstallResult => {
    const staged = status.availableVersion;
    apply({ type: 'available', version });
    if (quitting) {
      options.log(`Update ${staged} not installed: ${version} is on the feed. Quitting.`);
      return { status: 'unavailable', reason: `Update ${version} replaces ${staged}.` };
    }
    options.log(`Update ${staged} not installed: ${version} is on the feed. Getting it first.`);
    apply({ type: 'install-requested' });
    void download();
    return { status: 'downloading' };
  };

  const tryInstall = async (relaunch: boolean): Promise<InstallResult> => {
    cancelRecheck?.();
    cancelRecheck = null;
    const generation = restartGeneration;
    const runs = await options.activeRuns();
    if (generation !== restartGeneration)
      return { status: 'unavailable', reason: 'Restart cancelled.' };
    const decision = installDecision(status, runs);
    if (decision.status === 'waiting' && !quitting) {
      apply({ type: 'waiting' });
      cancelRecheck = later(() => void tryInstall(relaunch), RUNS_RECHECK_MS);
    }
    if (decision.status !== 'installing' || !driver) return decision;
    stopStallWatch();
    apply({ type: 'installing' });
    const instead = await versionToGetInstead(
      driver,
      quitting ? QUIT_RECHECK_TIMEOUT_MS : RESTART_RECHECK_TIMEOUT_MS,
    );
    if (status.phase !== 'installing') {
      return { status: 'unavailable', reason: status.error ?? 'No update is ready yet.' };
    }
    if (instead) return getInstead(instead);
    driver.install(relaunch);
    if (!quitting) cancelStallWatch = later(reportStall, INSTALL_STALL_TIMEOUT_MS);
    return decision;
  };

  const check = async () => {
    if (!driver || status.phase === 'checking' || status.phase === 'downloading') return status;
    if (status.phase === 'installing') return status;
    apply({ type: 'checking', at: new Date() });
    try {
      const version = await driver.check();
      if (!version) {
        apply({ type: 'not-available' });
        return status;
      }
      if (status.phase === 'ready' && status.availableVersion === version) return status;
      if (version === options.skippedVersion) {
        apply({ type: 'skipped', version });
        return status;
      }
      apply({ type: 'available', version });
      if (prefs.autoDownload || status.installRequested) await download();
    } catch (error) {
      apply({ type: 'error', message: errorText(error) });
    }
    return status;
  };

  const updatePrefs = async (next: UpdatePrefs) => {
    prefs = next;
    await options.savePrefs(next);
  };

  return {
    status: () => status,
    check,
    cancelRestart() {
      if (quitting || status.phase !== 'ready' || !status.waitingForRuns) return false;
      restartGeneration++;
      cancelRecheck?.();
      cancelRecheck = null;
      apply({ type: 'restart-cancelled' });
      return true;
    },
    async requestInstall() {
      if (status.phase === 'ready') return tryInstall(true);
      if (status.phase === 'available' || status.phase === 'downloading') {
        apply({ type: 'install-requested' });
        if (status.phase === 'available') void download();
        return { status: 'downloading' };
      }
      if (status.phase === 'installing') return { status: 'installing' };
      return { status: 'unavailable', reason: 'There is no update to install.' };
    },
    async setChannel(channel) {
      if (channel === prefs.channel) return status;
      await updatePrefs({ ...prefs, channel });
      apply({ type: 'channel', channel });
      driver?.configure(driverSettings(channel));
      void check();
      return status;
    },
    async setAutoDownload(on) {
      await updatePrefs({ ...prefs, autoDownload: on });
      apply({ type: 'auto-download', on });
      if (on && status.phase === 'available') void download();
      return status;
    },
    takeOverQuit() {
      stopStallWatch();
      if (quitting || status.phase !== 'ready' || !driver) return false;
      quitting = true;
      void tryInstall(false).then((result) => {
        if (result.status !== 'installing') {
          options.quit();
          return;
        }
        later(options.quit, QUIT_HANDOFF_TIMEOUT_MS);
      });
      return true;
    },
    dispose() {
      restartGeneration++;
      cancelRecheck?.();
      stopStallWatch();
    },
  };
}
