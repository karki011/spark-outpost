import path from 'node:path';
import { writeFile } from 'node:fs/promises';
import {
  app,
  autoUpdater as nativeUpdater,
  BrowserWindow,
  dialog,
  powerSaveBlocker,
  session,
  type IpcMainInvokeEvent,
} from 'electron';
import { BROWSER_HOST_ENV } from '@spark-outpost/contracts';
import { createLaunchRouting, listenForLaunches } from './launch-routing.ts';
import { applyBackgroundLaunch, isBackgroundLaunch } from './background-launch.ts';
import { createLaunchToken } from '../../server/src/api/launch-token.ts';
import { stableApiPort } from './api-port.ts';
import { waitForApi } from './api-ready.ts';
import { appearanceFile, readSavedTheme } from './appearance.ts';
import { startBootTeasers } from './boot-teaser-host.ts';
import { prepareBoot, reportingSteps } from './boot-steps.ts';
import { channelConfig, channelIcons, channelPaths, resolveChannel } from './channel.ts';
import { settingsFile } from './companion-settings.ts';
import { startCompanionHost, type CompanionHost } from './desktop-companion.ts';
import { detectGit, gitMissing } from './git.ts';
import { adoptWindowsPath } from './windows-path.ts';
import { appLayout } from './layout.ts';
import { bundledCloudflared } from './cloudflared.ts';
import { focusingLinks, setLinkOpening } from './link-opening.ts';
import { freePort, LOOPBACK, portIsFree } from './ports.ts';
import { DUMP_TOOL_DIRS } from './data-backup.ts';
import { guardDownloads } from './downloads.ts';
import { FileLog, sourceLogger } from './file-log.ts';
import { scheduleHeartbeat, type HeartbeatTimer } from './heartbeat.ts';
import { startHelp, type Help } from './help.ts';
import { setAppIdentity } from './app-identity.ts';
import type { Database, DatabaseOptions } from './postgres.ts';
import { LocalRuntime } from './runtime-client.ts';
import { serverEntry } from './runtime-entries.ts';
import { startPrivacy, type Privacy } from './privacy.ts';
import {
  apiEnv,
  browserWorkerEnv,
  POSTGRES_LOCALE,
  workerEnv,
  type ServerLaunch,
} from './server-env.ts';
import { startAgentHosts, type AgentHosts } from './agent-hosts.ts';
import { historyPoster } from './browser/history-client.ts';
import type { ServiceOptions } from './service.ts';
import { RuntimeServices } from './runtime-services.ts';
import { createQuitPolicy } from './quit-policy.ts';
import { createShutdown } from './shutdown.ts';
import { bakedServerEnv } from './baked-env.ts';
import { adoptLoginShellPath } from './shell-path.ts';
import { startupMigrationEffects } from './startup-migration.ts';
import {
  failureDialog,
  isMigrationFailure,
  previousVersionInstructions,
} from './update-failure.ts';
import { readFeedUrl, updateConfigFile } from './update-feed.ts';
import { guardMigrations, readSkippedVersion, skippedVersionFile } from './update-migration.ts';
import { startUpdater, type Updater } from './updater.ts';
import { fetchActiveRuns } from './active-runs.ts';
import { showFailureDialog } from './error-dialog.ts';
import { makeDataFolderPrivate } from './private-folder.ts';
import { readKeepAwake, startKeepAwake, type KeepAwake } from './keep-awake.ts';
import { apiOrigin, targetsApi } from './api-token.ts';
import { IPC } from './ipc-channels.ts';
import { openSparkWindow, type SparkWindow } from './spark-window.ts';
import { startStorageSync, type StorageSync } from './storage-sync.ts';
import { listenForTheme } from './theme-listener.ts';
import { webStorageFile } from './web-storage.ts';
import { attachApiToken, openExternal } from './window.ts';

const config = channelConfig(resolveChannel(app.isPackaged));
const paths = channelPaths(process.env.SPARK_APP_DATA ?? app.getPath('appData'), config);
const layout = appLayout({
  isPackaged: app.isPackaged,
  appPath: app.getAppPath(),
  resourcesPath: process.resourcesPath,
});
const bootstrap = path.join(import.meta.dirname, 'server-entry.js');
const preload = path.join(import.meta.dirname, 'preload.cjs');
const bootPreload = path.join(import.meta.dirname, 'boot-preload.cjs');
const icons = channelIcons(path.join(app.getAppPath(), 'assets'), config);

const background = isBackgroundLaunch(process.env);
if (background) applyBackgroundLaunch(app, process.platform);

setAppIdentity(config, icons.app);
app.commandLine.appendSwitch('ignore-connections-limit', LOOPBACK);
app.setPath('userData', paths.userData);
app.setAppLogsPath(paths.logs);
process.env.LC_ALL = POSTGRES_LOCALE;

let database: Database | null = null;
let runtime: LocalRuntime | null = null;
let services: RuntimeServices | null = null;
let spark: SparkWindow | null = null;
let origin: string | null = null;
let savedTheme: string | null = null;
let companionHost: CompanionHost | null = null;
let failureHelp: string | null = null;
let updater: Updater | null = null;
let help: Help | null = null;
let privacy: Privacy | null = null;
let heartbeat: HeartbeatTimer | null = null;
let keepAwake: KeepAwake | null = null;
let storage: StorageSync | null = null;
let browser: AgentHosts | null = null;
const fileLog = new FileLog({ dir: paths.logs });

const log = (source: string) => sourceLogger(fileLog, source);

const mainLog = log('main');
makeDataFolderPrivate(paths.userData, mainLog);
const bootTeasers = startBootTeasers({
  userData: paths.userData,
  version: app.getVersion(),
  log: log('teasers'),
});

function supervise(
  name: string,
  entry: string,
  env: NodeJS.ProcessEnv,
  ready: () => boolean,
  connect?: ServiceOptions['connect'],
) {
  services!.start(
    {
      name,
      bootstrap,
      entry,
      cwd: layout.serverDir,
      env,
      log: log(name),
      ...(connect ? { connect } : {}),
    },
    ready,
  );
}

async function stopEverything(): Promise<void> {
  const keepTerminals = quitPolicy.keepsTerminals();
  await bootTeasers.saveNow();
  await services?.stop(keepTerminals);
  services = null;
  mainLog(
    `API and worker stopped${keepTerminals ? ', Terminal sessions kept' : ''}; stopping the local runtime.`,
  );
  await runtime?.stop(keepTerminals);
  runtime = null;
  database = null;
  mainLog('Stopped.');
}

function closeWindows(): void {
  storage?.dispose();
  storage = null;
  browser?.dispose();
  browser = null;
  heartbeat?.dispose();
  heartbeat = null;
  keepAwake?.dispose();
  keepAwake = null;
  updater?.dispose();
  updater = null;
  help?.dispose();
  help = null;
  privacy?.dispose();
  privacy = null;
  companionHost?.dispose();
  companionHost = null;
  launchRouting.stopped();
  for (const open of BrowserWindow.getAllWindows()) open.destroy();
}

const showError = (message: string, detail: string) =>
  showFailureDialog(config.appName, failureHelp, message, detail);

const quitPolicy = createQuitPolicy();
const shutdown = createShutdown({
  stop: stopEverything,
  closeWindow: closeWindows,
  showError,
  exit: (code) => app.exit(code),
});

function fail(message: string, detail: string): void {
  if (!shutdown.failed.aborted) {
    console.error(`[main] ${message}\n${detail}`);
    fileLog.write('main', `${message}\n${detail}`);
  }
  shutdown.fail(message, detail);
}

async function migrateBeforeStart(launchInfo: ServerLaunch, options: DatabaseOptions) {
  const effects = startupMigrationEffects({
    paths,
    migrationsDir: path.join(layout.serverDir, 'migrations'),
    toolDirs: [path.join(process.resourcesPath, 'postgres-tools/bin'), ...DUMP_TOOL_DIRS],
    databaseUrl: () => launchInfo.databaseUrl,
    stopDatabase: async () => {
      await database?.stop();
      database = null;
    },
    startDatabase: async () => {
      database = await runtime!.database(options);
    },
    runMigrate: () =>
      services!.once({
        name: 'Spark Outpost Migrate',
        bootstrap,
        entry: serverEntry(layout.serverDir, 'migrate'),
        cwd: layout.serverDir,
        env: workerEnv(launchInfo),
        log: log('migrate'),
      }),
    log: log('migrate'),
  });
  const result = await guardMigrations(
    app.getVersion(),
    reportingSteps(effects, (step) => spark?.status(step)),
  );
  if (!isMigrationFailure(result)) return true;
  const context = {
    appName: config.appName,
    version: app.getVersion(),
    arch: process.arch,
    feedUrl: await readFeedUrl(updateConfigFile(process.resourcesPath)),
    userData: paths.userData,
  };
  const instructions = path.join(paths.userData, 'previous-version-instructions.txt');
  await writeFile(instructions, previousVersionInstructions(result, context));
  failureHelp = instructions;
  const { message, detail } = failureDialog(result, context);
  fail(message, detail);
  return false;
}

function quitAfterSaving(): void {
  void (storage?.capture() ?? Promise.resolve()).finally(() => shutdown.quit());
}

async function launch(): Promise<void> {
  savedTheme = await readSavedTheme(appearanceFile(paths.userData));
  listenForTheme({
    file: appearanceFile(paths.userData),
    trusted: (url) => origin !== null && targetsApi(url, origin),
    saved: () => savedTheme,
    remember: (theme) => void (savedTheme = theme),
    log: mainLog,
  });
  showSpark();
  if (!app.isPackaged) app.dock?.setIcon(icons.app);
  if (config.badge) app.dock?.setBadge(config.badge);

  runtime = await LocalRuntime.connect({
    userData: paths.userData,
    version: app.getVersion(),
    serverDir: layout.serverDir,
    bootstrap: path.join(import.meta.dirname, 'runtime-host.js'),
    log: (name, line) => log(name)(line),
  });
  services = new RuntimeServices(runtime, fail, mainLog);
  const existingRuntime = await runtime.info();
  const databaseOptions: DatabaseOptions = {
    dataDir: paths.postgresData,
    passwordFile: paths.postgresPassword,
    port: existingRuntime.database?.port ?? (await freePort()),
    log: log('postgres'),
  };
  spark?.status('database');
  const started = await prepareBoot({
    startDatabase: async () => {
      database = await runtime!.database(databaseOptions);
      return database;
    },
    adoptShellPath: async () => {
      if (process.platform === 'win32') await adoptWindowsPath(process.env);
      else if (app.isPackaged) await adoptLoginShellPath(process.env);
    },
    checkTools: async () => {
      if (!(await detectGit())) await dialog.showMessageBox({ type: 'warning', ...gitMissing() });
    },
  });
  const apiPort =
    existingRuntime.api?.port ??
    (await stableApiPort(paths.userData, {
      isFree: portIsFree,
      fallback: freePort,
      log: mainLog,
    }));
  const apiUrl = apiOrigin(LOOPBACK, apiPort);
  const token = existingRuntime.api?.token ?? createLaunchToken();
  const launchInfo: ServerLaunch = {
    config,
    paths,
    databaseUrl: started.url,
    apiPort,
    apiOrigin: apiUrl,
    token,
    version: app.getVersion(),
    webRoot: layout.webRoot,
    tmuxBin: (!app.isPackaged && process.env.SPARK_TMUX_BIN) || layout.tmuxBin,
    cloudflaredBin: bundledCloudflared(layout.cloudflaredBin, app.isPackaged),
    baseEnv: { ...(await bakedServerEnv(app.getAppPath(), layout)), ...process.env },
  };
  if (!existingRuntime.api && !(await migrateBeforeStart(launchInfo, databaseOptions))) return;
  await runtime.configure({ port: apiPort, token, version: app.getVersion() });

  spark?.status('spark');
  const trusted = (event: IpcMainInvokeEvent) => targetsApi(event.senderFrame?.url ?? '', apiUrl);
  const openComputers = (add: boolean) => companionHost?.openComputers(add);
  const browserHost = await startAgentHosts(
    {
      window: () => spark?.window ?? null,
      trusted,
      userData: paths.userData,
      blockedPorts: [apiPort, databaseOptions.port],
      log: log('browser'),
      history: historyPoster(apiUrl, token),
    },
    { helperPath: layout.macControlBin, origin: () => origin, preload, trusted, log: log('mac') },
    { helperPath: layout.calendarBin, seedPath: layout.calendarSeedBin, log: log('calendar') },
    { openExternal, openComputers, log: log('remote-spark') },
  );
  browser = browserHost;
  setLinkOpening(focusingLinks(browserHost.links, () => spark?.focus()));
  let apiReady = false;
  supervise(
    'Spark Outpost API',
    serverEntry(layout.serverDir, 'api'),
    { ...apiEnv(launchInfo), [BROWSER_HOST_ENV]: '1' },
    () => apiReady,
    (port) => browserHost.connectWorker(port),
  );
  await waitForApi(apiUrl, token, shutdown.failed);
  apiReady = true;
  supervise(
    'Spark Outpost Worker',
    serverEntry(layout.serverDir, 'worker'),
    browserWorkerEnv(launchInfo),
    () => true,
    (port) => browserHost.connectWorker(port),
  );

  attachApiToken(apiUrl, token);
  if (process.platform === 'darwin')
    session.defaultSession.setDisplayMediaRequestHandler((_request, respond) => respond(null), {
      useSystemPicker: true,
    });
  guardDownloads(session.defaultSession, {
    focus: () => spark?.focus(),
    log: log('downloads'),
  });
  storage = await startStorageSync({
    file: webStorageFile(paths.userData),
    origin: apiUrl,
    log: log('settings'),
  });
  origin = apiUrl;
  if (spark) spark.loadApp(apiUrl);
  else showSpark();
  privacy = startPrivacy({ trusted, userData: paths.userData, log: log('lock') });
  let pendingSettings: 'settings' | 'feedback' | undefined;
  help = startHelp({
    version: app.getVersion(),
    logsFolder: paths.logs,
    rulesFile: path.join(paths.userData, config.branchPrefix, 'settings.json'),
    apiUrl,
    token,
    trusted: (event) => targetsApi(event.senderFrame?.url ?? '', apiUrl),
    openSettings: (target) => {
      showSpark();
      if (companionHost) companionHost.openSettings(target);
      else pendingSettings = target;
    },
    mainWindow: () => spark?.window ?? null,
    paneShortcut: (shortcut) => browserHost.menuShortcut(shortcut),
    log: log('help'),
  });
  updater = await startUpdater({
    enabled: config.autoUpdate,
    version: app.getVersion(),
    userData: paths.userData,
    feedUrl: await readFeedUrl(updateConfigFile(process.resourcesPath)),
    skippedVersion: await readSkippedVersion(skippedVersionFile(paths.userData)),
    preview: app.isPackaged ? undefined : process.env.SPARK_UPDATE_PREVIEW,
    activeRuns: () => fetchActiveRuns(apiUrl, token),
    trusted: (event) => targetsApi(event.senderFrame?.url ?? '', apiUrl),
    broadcast: (status) => {
      for (const open of BrowserWindow.getAllWindows()) {
        if (!open.isDestroyed()) open.webContents.send(IPC.updatesChanged, status);
      }
    },
    quit: quitAfterSaving,
    installing: quitPolicy.installing,
    relaunch: () => {
      quitPolicy.relaunching();
      app.relaunch();
      quitAfterSaving();
    },
    log: log('updates'),
  });
  heartbeat = await scheduleHeartbeat({
    apiUrl,
    token,
    version: app.getVersion(),
    appPath: app.getAppPath(),
    userData: paths.userData,
    devChannel: config.channel === 'dev',
    env: process.env,
  });
  keepAwake = startKeepAwake({
    read: () => readKeepAwake(apiUrl, token),
    blocker: powerSaveBlocker,
    log: log('keep-awake'),
  });
  bootTeasers.watch(apiUrl, token);
  companionHost = await startCompanionHost({
    appName: config.appName,
    channelBadge: config.badge,
    origin: apiUrl,
    apiToken: token,
    preload,
    settingsPath: settingsFile(paths.userData),
    trayIcon: icons.tray,
    badgeWindow: () => spark?.window ?? null,
    showSpark,
    showThisComputer: () => browser?.showThisComputer(),
    quit: () => app.quit(),
    log: mainLog,
  });
  if (app.isPackaged) app.setAsDefaultProtocolClient(config.linkScheme);
  if (pendingSettings) companionHost.openSettings(pendingSettings);
  launchRouting.ready(companionHost);
  void spark?.finished.then(() => companionHost?.companion.resume());
  mainLog(`${config.appName} ${app.getVersion()} ready on ${apiUrl}; data in ${paths.userData}.`);
}

function openSpark(): SparkWindow {
  const opened = openSparkWindow({
    config,
    preload,
    bootPreload,
    bootPage: path.join(layout.webRoot, 'boot.html'),
    theme: savedTheme,
    log: mainLog,
  });
  opened.window.on('closed', () => {
    browser?.windowClosed();
    if (spark === opened) spark = null;
  });
  if (origin) opened.loadApp(origin);
  return opened;
}

const launchRouting = createLaunchRouting({
  scheme: config.linkScheme,
  argv: process.argv,
  showSpark,
});

function showSpark(): void {
  if (shutdown.failed.aborted) return;
  if (!spark) {
    spark = openSpark();
    return;
  }
  spark.focus();
  if (!background) app.focus({ steal: true });
}

if (!app.requestSingleInstanceLock({ background })) {
  app.quit();
} else {
  listenForLaunches(app, launchRouting, showSpark);
  app.on('window-all-closed', () => undefined);
  for (const signal of ['SIGINT', 'SIGTERM'] as const) process.on(signal, () => app.quit());
  nativeUpdater.on('before-quit-for-update', () => {
    quitPolicy.quittingForUpdate();
    companionHost?.dispose();
    companionHost = null;
    launchRouting.stopped();
  });
  app.on('before-quit', (event) => {
    event.preventDefault();
    if (updater?.takeOverQuit()) return;
    quitAfterSaving();
  });
  app
    .whenReady()
    .then(launch)
    .catch((error: Error) => {
      fail('Startup failed.', error.message);
    });
}
