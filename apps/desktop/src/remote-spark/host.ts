import type { BrowserWindow } from 'electron';
import {
  remoteSparkBridgeFromHostSchema,
  remoteSparkBridgeToHostSchema,
  type RemoteSparkBridgeFromHost,
} from '@spark-outpost/contracts';
import type { AppLockGate } from '../app-lock-gate.ts';
import type { BridgePort, WorkerBridge } from '../browser/bridge.ts';
import { endRemoteSession } from './end-session.ts';
import {
  clearRemoteSparkSession,
  remoteSparkSession,
  type RemoteSparkGuards,
} from './partition.ts';
import { startRemoteSparkWatcher } from './watcher.ts';
import { showRemoteSparkHere } from './in-place.ts';
import { popUpTileMenu, tileMenuItems, type SwitchChoice } from './switch-menu.ts';
import type { RemoteSparkOpen, RemoteSparkSurface, RemoteSparkSurfaceHooks } from './views.ts';
import { openRemoteSparkWindow } from './window.ts';

type SleepEvent = 'suspend' | 'resume';

interface SleepSource {
  on(event: SleepEvent, listener: () => void): unknown;
  off(event: SleepEvent, listener: () => void): unknown;
}

export interface RemoteSparkHostOptions extends RemoteSparkGuards {
  power: SleepSource;
  openExternal(url: string): void;
  window?(): BrowserWindow | null;
  openComputers?(add: boolean): void;
  gate?: AppLockGate;
}

export interface RemoteSparkHost {
  connect(port: BridgePort): WorkerBridge;
  showThisComputer(): void;
  keepOnTop(): void;
  dispose(): void;
}

export function startRemoteSparkHost(options: RemoteSparkHostOptions): RemoteSparkHost {
  const surfaces = new Map<string, RemoteSparkSurface>();
  const shown = new Map<string, RemoteSparkOpen>();
  const hostnames = new Map<string, string>();
  const offline = new Set<string>();
  const ports = new Set<BridgePort>();

  const tell = (message: RemoteSparkBridgeFromHost) => {
    if (!remoteSparkBridgeFromHostSchema.safeParse(message).success) return;
    for (const port of ports) port.post(message);
  };

  const watcher = startRemoteSparkWatcher({
    guards: options,
    status: (id, reach) => {
      if (reach.status === 'offline') offline.add(id);
      else offline.delete(id);
      tell({ kind: 'remote-spark:status', id, ...reach });
    },
    signedOut: (id) => {
      offline.delete(id);
      tell({ kind: 'remote-spark:signed-out', id });
    },
  });
  let watchPort: BridgePort | null = null;
  options.power.on('suspend', watcher.pause);
  options.power.on('resume', watcher.resume);

  const mainWindow = (): BrowserWindow | null => {
    const window = options.window?.() ?? null;
    return window && !window.isDestroyed() ? window : null;
  };

  const remember = (id: string, change: Partial<RemoteSparkOpen>) => {
    const spark = shown.get(id);
    if (spark) shown.set(id, { ...spark, ...change });
  };

  const hooksFor = (
    { id, hostname }: RemoteSparkOpen,
    surface: () => RemoteSparkSurface | undefined,
  ): RemoteSparkSurfaceHooks => ({
    guards: options,
    gate: options.gate,
    openExternal: options.openExternal,
    changed(value) {
      remember(id, { cookie: value });
      tell({ kind: 'remote-spark:cookie', id, hostname, value });
    },
    accessChanged(value) {
      remember(id, { access: value });
      tell({ kind: 'remote-spark:access', id, hostname, value });
    },
    signedOut() {
      remember(id, { cookie: null });
      tell({ kind: 'remote-spark:signed-out', id });
    },
    phase: (phase) => tell({ kind: 'remote-spark:phase', id, phase }),
    menu: (movable) => setImmediate(() => showMenu(id, surface(), movable)),
    closed() {
      if (surfaces.get(id) !== surface()) return;
      surfaces.delete(id);
      shown.delete(id);
    },
  });

  const open = (spark: RemoteSparkOpen) => {
    hostnames.set(spark.id, spark.hostname);
    const window = spark.place === 'here' ? mainWindow() : null;
    const place = window ? 'here' : 'window';
    const existing = surfaces.get(spark.id);
    if (existing?.place === place) {
      remember(spark.id, { name: spark.name, deviceName: spark.deviceName, sparks: spark.sparks });
      existing.focus();
      return;
    }
    existing?.close();
    if (window) {
      for (const other of [...surfaces.values()]) {
        if (other.place === 'here') other.close();
      }
    }
    const hooks = hooksFor(spark, () => surface);
    const surface: RemoteSparkSurface = window
      ? showRemoteSparkHere(spark, hooks, window)
      : openRemoteSparkWindow(spark, hooks);
    surfaces.set(spark.id, surface);
    shown.set(spark.id, spark);
  };

  const showMenu = (id: string, from: RemoteSparkSurface | undefined, movable: boolean) => {
    const spark = shown.get(id);
    if (!spark || from === undefined || surfaces.get(id) !== from) return;
    const window = from.window();
    if (!window) return;
    const choose = (choice: SwitchChoice) => {
      if (surfaces.get(spark.id) !== from) return;
      if (choice.to === 'local') from.close();
      else if (choice.to === 'spark') tell({ kind: 'remote-spark:switch', id: choice.id });
      else if (choice.to === 'place') {
        const current = shown.get(id);
        if (!current) return;
        open({ ...current, code: null, place: choice.place });
        surfaces.get(id)?.focus();
      } else options.openComputers?.(choice.to === 'add');
    };
    const computers = {
      local: spark.deviceName,
      current: spark.id,
      sparks: spark.sparks,
      offline: (other: string) => offline.has(other),
    };
    const menu = { hostname: spark.hostname, place: from.place, movable, computers };
    popUpTileMenu(window, tileMenuItems(menu, choose));
  };

  const endSession = async (id: string) => {
    const hostname = hostnames.get(id);
    hostnames.delete(id);
    if (hostname === undefined) return;
    try {
      await endRemoteSession(remoteSparkSession(id, hostname, options), hostname);
    } catch {
      return;
    }
  };

  const close = async (id: string) => {
    watcher.forget(id);
    offline.delete(id);
    surfaces.get(id)?.close();
    surfaces.delete(id);
    shown.delete(id);
    await endSession(id);
    await clearRemoteSparkSession(id).catch(() =>
      options.log('Could not clear a remote Spark window session.'),
    );
  };

  return {
    connect(port) {
      return {
        receive(raw) {
          const parsed = remoteSparkBridgeToHostSchema.safeParse(raw);
          if (!parsed.success) return;
          ports.add(port);
          try {
            if (parsed.data.kind === 'remote-spark:open') open(parsed.data);
            else if (parsed.data.kind === 'remote-spark:close') void close(parsed.data.id);
            else {
              watchPort = port;
              for (const spark of parsed.data.sparks) hostnames.set(spark.id, spark.hostname);
              watcher.watch(parsed.data.sparks);
            }
          } catch (error) {
            options.log(`A remote Spark window did not open: ${(error as Error).message}`);
          }
        },
        close() {
          ports.delete(port);
          if (watchPort !== port) return;
          watchPort = null;
          watcher.stop();
        },
      };
    },
    keepOnTop() {
      for (const surface of surfaces.values()) surface.raise?.();
    },
    showThisComputer() {
      for (const surface of [...surfaces.values()]) {
        if (surface.place === 'here') surface.close();
      }
    },
    dispose() {
      options.power.off('suspend', watcher.pause);
      options.power.off('resume', watcher.resume);
      watcher.stop();
      for (const surface of [...surfaces.values()]) surface.close();
      surfaces.clear();
      shown.clear();
      ports.clear();
    },
  };
}
