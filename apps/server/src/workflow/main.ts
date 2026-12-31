import { loginShellEnv, loginShellPath, userLoginShell } from '../setup/login-path.ts';
import type { IntakeDeps } from '../advisor/jev-types.ts';
import { createCodeScanner } from '../codescan/scanner.ts';
import { loadConfig, sparkDataDir } from '../config.ts';
import { chatFoldersBase } from '../chat-files/folders.ts';
import { startHostedRuns } from '../hosted/run-settings.ts';
import { ActiveWork, startLagMonitor } from '../diagnostics/event-loop-lag.ts';
import { createDb, POOL_MAX } from '../persistence/db.ts';
import { configuredBackup } from '../persistence/startup-backup.ts';
import { migrateOrExit } from '../persistence/migrate-startup.ts';
import { keepListening, listen } from '../persistence/notifications.ts';
import { expireDeadLeases, registerWorker } from '../persistence/sole-worker.ts';
import { dispatchRunSignal, RUN_SIGNAL_CHANNEL } from '../persistence/run-signals.ts';
import { runCommand } from '../setup/command.ts';
import { configuredSecretStore } from '../setup/secrets.ts';
import { gitHubAppConfig } from '../ship/github/app-config.ts';
import { locateCli } from '../setup/verify.ts';
import { startMapScheduler } from '../map/scheduler.ts';
import { ApprovalWaiters } from './approval-waiters.ts';
import { scanIndexPace } from '../map/scan-index-pace.ts';
import { flushBufferedText } from './run-appender.ts';
import { ParkedTurns } from './parked-turns.ts';
import { startWorker } from './worker.ts';
import { executorOptions, sparkToolDeps } from './executor-deps.ts';
import { startSparkMcpHost } from '../spark-mcp/host.ts';
import { startSparkActionFollowThrough } from '../spark-mcp/actions/follow-through.ts';
import { startPrFollowUp } from '../pr-follow-up/poller.ts';
import { pollNowForApproval } from '../persistence/pr-watches.ts';
import { startGithubGateway } from '../pr-tracking/gateway.ts';
import { POLL_CHANNEL } from '../pr-tracking/refresh.ts';
import { connectDesktopBrowser } from '../browser/host-client.ts';
import { processKillsSent } from '../terminal/process-group.ts';

const gatewayToken = process.env.SPARK_GITHUB_GATEWAY_TOKEN;
delete process.env.SPARK_GITHUB_GATEWAY_TOKEN;
const config = loadConfig();
const chatFolders = chatFoldersBase(
  startHostedRuns(config, sparkDataDir(config)).workRoot,
  config.BRANCH_PREFIX,
);
const db = createDb(config.DATABASE_URL, { max: POOL_MAX.worker });
await migrateOrExit(db, { backup: configuredBackup(config) });

const activeWork = new ActiveWork();
const stopLagMonitor = startLagMonitor({ processName: 'worker', work: activeWork });
const approvalWaiters = new ApprovalWaiters();
const secrets = configuredSecretStore(config);
const jevDeps: IntakeDeps = { db, secrets, fetch, baseUrl: config.TYPESAFE_BASE_URL };
const loginShell = userLoginShell(config.CLI_LOOKUP_LOGIN_SHELL);
const githubApp = gitHubAppConfig(config);
const codeScan = createCodeScanner(db, { scanIndexPace: scanIndexPace({ db }) });
const desktopBrowser = connectDesktopBrowser(process.env, process);
const parkedTurns = new ParkedTurns();
const executorContext = { config, db, secrets, loginShell, githubApp, chatFolders };
const { deps: sparkDeps, clones } = sparkToolDeps({ ...executorContext, codeScan, desktopBrowser });
const sparkTools = await startSparkMcpHost(sparkDeps);
desktopBrowser?.blockPorts([sparkTools.port]);
const sparkActions = await startSparkActionFollowThrough(sparkDeps);
const presence = await registerWorker(config.DATABASE_URL, {
  whenAlone: () => expireDeadLeases(db),
});
const worker = startWorker(
  executorOptions(executorContext, {
    activeWork,
    approvalWaiters,
    parked: parkedTurns,
    sparkTools,
  }),
);
const projectMap = startMapScheduler({
  db,
  scanner: codeScan,
  jev: jevDeps,
  rootPrefix: config.MAP_ROOT_PREFIX ?? null,
});
const prFollowUp = startPrFollowUp({
  db,
  github: {
    secrets,
    runCommand,
    fetch,
    apiUrl: config.GITHUB_API_URL,
    app: githubApp,
    locateGh: () => locateCli('gh', runCommand, loginShell),
    loginPath: loginShellPath(runCommand, loginShell),
    loginEnv: loginShellEnv(runCommand, loginShell),
  },
  branchPrefix: config.BRANCH_PREFIX,
  jev: jevDeps,
});
const listener = await keepListening(config.DATABASE_URL, 'jobs', () => worker.wake(), {
  onBack: () => worker.wake(),
});
const approvalListener = await listen(config.DATABASE_URL, 'approvals', (id) => {
  approvalWaiters.notify(id);
  sparkActions.wake();
  void pollNowForApproval(db, id)
    .then((found) => {
      if (found) prFollowUp.wake();
    })
    .catch(() => undefined);
});
const prPollListener = await listen(config.DATABASE_URL, POLL_CHANNEL, () => prFollowUp.wake());
const gateway =
  gatewayToken && config.SPARK_DEPLOYMENT === 'local'
    ? startGithubGateway(db, { ...process.env, SPARK_GITHUB_GATEWAY_TOKEN: gatewayToken })
    : null;
const runSignalListener = await listen(config.DATABASE_URL, RUN_SIGNAL_CHANNEL, dispatchRunSignal);
console.log(`Worker running with ${config.AGENT_RUNTIME} agents.`);

const shutdown = async () => {
  stopLagMonitor();
  await listener.close();
  await approvalListener.close();
  await gateway?.stop();
  await prPollListener.close();
  await runSignalListener.close();
  await projectMap.stop();
  await prFollowUp.stop();
  await worker.stop();
  await presence.close();
  await flushBufferedText();
  clones.stopAll();
  await sparkActions.stop();
  await sparkTools.close();
  await processKillsSent();
  await db.end();
  process.exit(0);
};
process.once('SIGINT', shutdown);
process.once('SIGTERM', shutdown);
