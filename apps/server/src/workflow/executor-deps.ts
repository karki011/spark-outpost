import { slackcliFinder } from '../slackcli/find.ts';
import { loginShellEnv, loginShellPath } from '../setup/login-path.ts';
import type { CodeScanner } from '../codescan/scanner.ts';
import { sparkDataDir, type Config } from '../config.ts';
import { chatResearchBase } from '../chat-files/research-copies.ts';
import { agentClones, type AgentClones } from '../projects/clone/agent-clones.ts';
import type { ActiveWork } from '../diagnostics/event-loop-lag.ts';
import type { Db } from '../persistence/db.ts';
import { runCommand } from '../setup/command.ts';
import type { SecretStore } from '../setup/secrets.ts';
import type { GitHubAppConfig } from '../ship/github/app-config.ts';
import { slackSignInConfig } from '../slack/sign-in-config.ts';
import { locateCli } from '../setup/verify.ts';
import type { ApprovalWaiters } from './approval-waiters.ts';
import { createProviders } from './providers.ts';
import { createMcpOAuth } from '../mcp/oauth.ts';
import { loginShellLocator } from '../agents/acp/agent-cli.ts';
import type { ParkedTurns } from './parked-turns.ts';
import { pgRunStore } from '../run-store/pg-run-store.ts';
import { WORKER_IDLE_POLL_MS, WORKER_RECOVERY_EVERY_MS } from './worker.ts';
import type { WorkerOptions } from './job-executor.ts';
import type { startSparkMcpHost } from '../spark-mcp/host.ts';
import type { SparkToolDeps } from '../spark-mcp/deps.ts';
import type { DesktopBrowser } from '../browser/host-client.ts';
import { agentCalendarHosts } from '../calendar/agent/access.ts';
import { googleClientConfig } from '../calendar/google/config.ts';
import { microsoftClientConfig } from '../calendar/microsoft/config.ts';
import { connectDesktopCalendar } from '../calendar/host-client.ts';
import { customAgentLauncher } from '../custom-agents/launch.ts';

export interface ExecutorContext {
  config: Config;
  db: Db;
  secrets: SecretStore;
  loginShell: string | null;
  githubApp: GitHubAppConfig | null;
  chatFolders: string;
}

export interface SparkToolContext extends ExecutorContext {
  codeScan: CodeScanner;
  desktopBrowser: DesktopBrowser | null;
}

export interface ExecutorRuntime {
  activeWork: ActiveWork;
  approvalWaiters: ApprovalWaiters;
  parked: ParkedTurns;
  sparkTools: Awaited<ReturnType<typeof startSparkMcpHost>>;
}

export function sparkToolDeps(context: SparkToolContext): {
  deps: SparkToolDeps;
  clones: AgentClones;
} {
  const { config, db, secrets, loginShell, githubApp, codeScan, desktopBrowser } = context;
  const sparkGitHub = {
    runCommand,
    apiUrl: config.GITHUB_API_URL,
    app: githubApp,
    locateGh: () => locateCli('gh', runCommand, loginShell),
    loginPath: loginShellPath(runCommand, loginShell),
    loginEnv: loginShellEnv(runCommand, loginShell),
  };
  const clones = agentClones({ ...sparkGitHub, db, secrets, fetch }, [
    config.SPARK_DATA_DIR,
    config.SPARK_LOG_DIR,
    config.BACKUP_DIR,
  ]);
  const deps: SparkToolDeps = {
    db,
    secrets,
    fetch,
    linearApiUrl: config.LINEAR_API_URL,
    slackApiUrl: config.SLACK_API_URL,
    slackSignIn: slackSignInConfig(config),
    github: sparkGitHub,
    branchPrefix: config.BRANCH_PREFIX,
    linkScheme: config.SPARK_LINK_SCHEME,
    codeScan,
    browser: desktopBrowser?.host,
    mac: desktopBrowser?.mac,
    calendar: agentCalendarHosts(connectDesktopCalendar(process.env, process), {
      db,
      secrets,
      fetch,
      client: googleClientConfig(config),
      microsoftClient: microsoftClientConfig(config),
    }),
    agentRuntime: config.AGENT_RUNTIME,
    chatFolders: context.chatFolders,
    shareOrigin: config.SPARK_SHARE_URL,
    clones: clones.jobsFor,
    researchCopies: chatResearchBase(sparkDataDir(config), config.BRANCH_PREFIX),
  };
  return { deps, clones };
}

export function executorOptions(context: ExecutorContext, runtime: ExecutorRuntime): WorkerOptions {
  const { config, db, secrets, loginShell, githubApp } = context;
  const { sparkTools } = runtime;
  return {
    db,
    runStore: pgRunStore(db),
    browserPane: sparkTools.browser,
    ...(config.AGENT_RUNTIME === 'fake' ? {} : { slackcli: slackcliFinder(null) }),
    activeWork: runtime.activeWork,
    approvalWaiters: runtime.approvalWaiters,
    providers: createProviders(
      config.AGENT_RUNTIME,
      config.FAKE_ACP_AGENT,
      secrets,
      sparkTools,
      loginShellLocator(loginShell),
      loginShellEnv(runCommand, loginShell),
      createMcpOAuth({ db, secrets }).bearer,
      customAgentLauncher(db, secrets),
    ),
    leaseSeconds: config.LEASE_SECONDS,
    pollMs: WORKER_IDLE_POLL_MS,
    recoveryEveryMs: WORKER_RECOVERY_EVERY_MS,
    sessionLimits: {
      idleMs: config.SESSION_IDLE_MINUTES * 60_000,
    },
    assistantIdleLimits: {
      idleMs: config.ASSISTANT_IDLE_COMPACT_SECONDS * 1000,
      minTokens: config.ASSISTANT_IDLE_COMPACT_TOKENS,
    },
    parked: runtime.parked,
    branchPrefix: config.BRANCH_PREFIX,
    chatFolders: context.chatFolders,
    researchCopies: chatResearchBase(sparkDataDir(config), config.BRANCH_PREFIX),
    shipAccess: {
      secrets,
      runCommand,
      fetch,
      apiUrl: config.GITHUB_API_URL,
      app: githubApp,
      locateGh: () => locateCli('gh', runCommand, loginShell),
      loginPath: loginShellPath(runCommand, loginShell),
      loginEnv: loginShellEnv(runCommand, loginShell),
    },
  };
}
