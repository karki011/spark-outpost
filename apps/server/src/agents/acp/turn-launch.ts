import { mkdir, mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  claudeConfigDir,
  loadPermissionRules,
  NO_PERMISSION_RULES,
  type PermissionRules,
} from '../../agent-config/permission-rules.ts';
import { gitControlGlobs } from '../../approvals/git-dirs.ts';
import { ProviderError, type ProviderTurn } from '../../providers/provider.ts';
import { sparkFloor, type SparkFloor } from '../../spark-rules/floor-flags.ts';
import { floorRulesNow } from '../../spark-rules/rules-store.ts';
import { resolveUserMcp } from '../../mcp/launch.ts';
import { together } from '../../workflow/together.ts';
import { primaryRoot, type PathPolicy } from '../../projects/path-policy.ts';
import { agentUser, shareWithAgent } from '../../hosted/agent-user.ts';
import { checkoutIdAt } from '../../hosted/checkout/layout.ts';
import { agentEnvironment, processEnvironment } from './agent-env.ts';
import { cliEnvironment } from './agent-cli.ts';
import { claudeCliDelivery } from './cli-version.ts';
import { supportsDo, type AgentDefinition } from './agents.ts';
import { CODEX_PLAIN_SANDBOX_NOTE, prepareCodexLaunch } from './codex-launch.ts';
import { codexGitWrites } from './codex-permissions.ts';
import { codexUserMcpNames } from './codex-mcp.ts';
import { connectionKey, launchInstructions, type ConnectionKey } from './connection-key.ts';
import { noFolderAccessNote, primaryOnlyNote } from './folder-notes.ts';
import { startLiveConnection, type LiveConnection } from './live-connection.ts';
import {
  namedMcpServers,
  prepareRepoSession,
  type NamedMcpServer,
  type RepoSession,
  withClaudeConnectors,
} from './repo-session.ts';
import { createPushGuard, type PushGuard } from './push-guard.ts';
import { keepsFirstPrompt } from './session-prompt.ts';
import { openProject } from './session-start.ts';
import {
  prepareUserPlugins,
  withUserPlugins,
  type UserPluginSession,
} from './user-plugin-session.ts';
import { replayFilter, type ReplayFilter } from './session-open.ts';
import {
  auditCodexInstructions,
  withCodexSpark,
  type SparkToolsHint,
} from './spark-instructions.ts';
import {
  sparkReserved,
  sparkToolsHint,
  withCodexSparkServer,
  type SparkTools,
} from './spark-tools.ts';
import type { AcpProviderOptions } from './acp-provider.ts';
import { hostedCredentialRevision } from '../../hosted/claude-account.ts';
import { withStartingModel } from './starting-model-env.ts';

export interface Workspace {
  cwd: string;
  home: string;
  policy: PathPolicy | null;
  notes: string[];
  changing: boolean;
  replay: ReplayFilter;
  repo: RepoSession | null;
  mcpServers: NamedMcpServer[];
  spark: SparkToolsHint | null;
  rules: PermissionRules;
  floor: SparkFloor;
}

function withPluginSession(
  repo: RepoSession | null,
  plugins: UserPluginSession | null,
  mcpServers: NamedMcpServer[],
): RepoSession | null {
  if (!plugins) return repo;
  const claude = withUserPlugins(repo?.claude ?? null, plugins, mcpServers);
  return { following: [], codex: null, ...repo, mcpServers, claude };
}

function withConnectors(
  repo: RepoSession | null,
  on: boolean,
  mcpServers: NamedMcpServer[],
): RepoSession | null {
  if (!on) return repo;
  const claude = withClaudeConnectors(
    repo?.claude ?? null,
    mcpServers.map((server) => server.name),
  );
  return { following: [], codex: null, mcpServers, ...repo, claude };
}

export interface LaunchPlan {
  workspace: Workspace;
  key: ConnectionKey;
  browsing: boolean;
  cannotPush: boolean;
  switchesPushing: boolean;
  scratch: string | null;
}

export async function discardScratch(plan: LaunchPlan): Promise<void> {
  if (plan.scratch) await rm(plan.scratch, { recursive: true, force: true });
}

function openedRoots(
  definition: AgentDefinition,
  turn: ProviderTurn,
  linked: readonly string[],
): readonly string[] {
  return turn.mode === 'do' && definition.doPrimaryRootOnly ? linked.slice(0, 1) : linked;
}

function assertCanChange(definition: AgentDefinition, turn: ProviderTurn): void {
  if (!supportsDo(definition)) {
    throw new ProviderError(`${definition.name} can't make changes in Do mode yet.`);
  }
  if (!turn.approvals) {
    throw new ProviderError('Do mode needs the approval gate, so the run was stopped.');
  }
}

async function turnFloor(): Promise<SparkFloor> {
  return sparkFloor(await floorRulesNow());
}

async function newScratch(): Promise<string> {
  const scratch = await mkdtemp(join(tmpdir(), 'spark-outpost-run-'));
  await shareWithAgent(scratch);
  return scratch;
}

async function orDiscard<Value>(work: Promise<Value>, scratch: Promise<string | null>) {
  try {
    return await work;
  } catch (error) {
    const made = await scratch.catch(() => null);
    if (made) await rm(made, { recursive: true, force: true });
    throw error;
  }
}

export async function planLaunch(
  options: AcpProviderOptions,
  turn: ProviderTurn,
  legacyPermissions: boolean,
): Promise<LaunchPlan> {
  const { definition } = options;
  const linked = turn.projectRoots ?? [];
  const roots = openedRoots(definition, turn, linked);
  const browsing = roots.length > 0 && definition.readsProjectFolders;
  const workdir = turn.session?.workdir ?? null;
  const making = workdir
    ? mkdir(workdir, { recursive: true })
        .then(() => shareWithAgent(workdir))
        .then(() => null)
    : newScratch();
  const [policy, scratch, userMcp, own, plugins, floor, credential] = await orDiscard(
    together([
      browsing ? openProject(definition, roots) : null,
      making,
      resolveUserMcp(turn.userMcp ?? [], options.secrets, options.mcpBearer),
      definition.repoStyle === 'codex' ? processEnvironment(options).then(codexUserMcpNames) : [],
      definition.repoStyle === 'claude' ? prepareUserPlugins(turn.userPlugins ?? []) : null,
      turnFloor(),
      hostedCredentialRevision(options.secrets, definition.id),
    ]),
    making,
  );
  const home = workdir ?? scratch ?? tmpdir();
  const cwd = policy ? primaryRoot(policy) : home;
  const spark = sparkToolsHint(options.sparkTools, turn.sparkScope, own);
  const reserved = sparkReserved(own);
  const pluginMcp = plugins?.mcpServers ?? [];
  const [projectRepo, rules] = await orDiscard(
    together([
      policy && turn.repo
        ? prepareRepoSession(
            turn.repo.filter((entry) => roots.includes(entry.root)),
            definition.repoStyle,
            userMcp,
            reserved,
            pluginMcp,
            plugins?.skillShell === true,
          )
        : null,
      definition.repoStyle === 'claude'
        ? loadPermissionRules(
            policy?.roots.map((root) => root.path) ?? [],
            claudeConfigDir(options.env ?? process.env),
          )
        : NO_PERMISSION_RULES,
    ]),
    making,
  );
  const mcpServers = projectRepo?.mcpServers ?? namedMcpServers([], userMcp, reserved, pluginMcp);
  const connectors =
    definition.repoStyle === 'claude' &&
    turn.spark?.claudeAiConnectors === true &&
    turn.settings.method === 'cli' &&
    process.platform !== 'win32';
  const repo = withConnectors(
    withPluginSession(projectRepo, plugins, mcpServers),
    connectors,
    mcpServers,
  );
  const notes = roots.length > 0 && !browsing ? [noFolderAccessNote(definition)] : [];
  if (roots.length < linked.length) notes.push(primaryOnlyNote(definition, roots[0]!));
  const stepEdits = policy !== null && turn.stepEdits === true && turn.mode !== 'do';
  const changing = policy !== null && (turn.mode === 'do' || stepEdits);
  if (changing && !stepEdits) assertCanChange(definition, turn);
  const working = stepEdits || turn.sparkWork === true;
  const cannotPush = working || (turn.changesProject === true && turn.publishes !== true);
  const switchesPushing = turn.live !== undefined && agentUser() === null;
  const key = connectionKey({
    agent: definition.id,
    acpV2: turn.acpV2,
    launch: options.launch ?? definition.launch(),
    method: turn.settings.method,
    cwd,
    roots: policy?.roots.map((root) => root.path) ?? [],
    files: [policy !== null, changing, turn.approvals !== undefined],
    gitControl: definition.repoStyle === 'claude' ? gitControlGlobs(policy?.roots ?? []) : [],
    browsing,
    cannotPush: switchesPushing ? 'switchable' : cannotPush,
    legacyPermissions,
    mcp: mcpServers,
    repo: repo ? { claude: repo.claude, codex: repo.codex } : null,
    ...(plugins
      ? { userPlugins: (turn.userPlugins ?? []).map((plugin) => plugin.fingerprint) }
      : {}),
    instructions: launchInstructions(turn, keepsFirstPrompt(definition)),
    sparkTools: spark,
    session: [turn.changesProject === true, turn.planning === true, stepEdits],
    codexServers: own,
    rules,
    floor,
    credential,
  });
  return {
    workspace: {
      cwd,
      home,
      policy,
      notes,
      changing,
      replay: replayFilter(turn.audit),
      repo,
      mcpServers,
      spark,
      rules,
      floor,
    },
    key,
    browsing,
    cannotPush,
    switchesPushing,
    scratch,
  };
}

export interface Spawned {
  connection: LiveConnection;
  notes: string[];
}

export async function spawnConnection(
  options: AcpProviderOptions,
  turn: ProviderTurn,
  plan: LaunchPlan,
  tools: SparkTools | null,
  legacyPermissions: boolean,
): Promise<Spawned> {
  const { definition } = options;
  const { workspace } = plan;
  const codex = withCodexSpark(workspace.repo?.codex ?? null, turn.spark, workspace.spark);
  if (definition.repoStyle === 'codex') auditCodexInstructions(turn.audit, codex);
  const located = options.launch ? {} : await cliEnvironment(definition, options.locateCli);
  const launchDir =
    definition.repoStyle === 'codex' ? await mkdtemp(join(tmpdir(), 'spark-codex-')) : null;
  let pushGuard: PushGuard | null = null;
  const cleanup = async () => {
    await pushGuard?.remove();
    if (plan.scratch) await rm(plan.scratch, { recursive: true, force: true });
    if (launchDir) await rm(launchDir, { recursive: true, force: true });
  };
  try {
    pushGuard = plan.switchesPushing ? await createPushGuard(plan.cannotPush) : null;
    const prepared =
      launchDir && located.CODEX_PATH
        ? await prepareCodexLaunch(located, launchDir, legacyPermissions)
        : { cli: located, profiles: !legacyPermissions };
    const launchEnv = await agentEnvironment(
      {
        ...options,
        codexProfiles: prepared.profiles,
        floor: workspace.floor,
        codexGitWrites: codexGitWrites(workspace.policy?.roots.map((root) => root.gitDirs) ?? []),
      },
      workspace.home,
      plan.browsing,
      codex,
      plan.cannotPush && !pushGuard,
    );
    const notes =
      definition.repoStyle === 'codex' && !prepared.profiles ? [CODEX_PLAIN_SANDBOX_NOTE] : [];
    const env = withCodexSparkServer(
      withStartingModel(definition, { ...launchEnv, ...prepared.cli }, turn.settings.model),
      definition.repoStyle === 'codex' ? tools : null,
    );
    const connection = await startLiveConnection({
      runKey: checkoutIdAt(workspace.cwd),
      launch: options.launch ?? definition.launch(),
      cwd: workspace.cwd,
      home: workspace.home,
      env: pushGuard ? pushGuard.guarded(env) : env,
      readsFiles: workspace.policy !== null,
      acpV2: turn.acpV2,
      tracksBackground: definition.cli === 'claude',
      cliDelivery: await claudeCliDelivery(located),
      holdsAcceptEdits: definition.id === 'claude',
      key: plan.key,
      pushGuard,
      cleanup,
    });
    return { connection, notes };
  } catch (error) {
    await cleanup();
    throw error;
  }
}
