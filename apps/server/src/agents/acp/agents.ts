import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import type { SessionConfigOption } from '@agentclientprotocol/sdk/unstable';
import type { ProviderId } from '@spark-outpost/contracts';
import {
  browserDataDir,
  browserDataRules,
  otherChatsRules,
  sparkRulesFlagRules,
} from '../../approvals/browser-data.ts';
import { DESTRUCTIVE_ASK_RULES } from '../../approvals/destroy.ts';
import { PUBLISH_COMMANDS } from '../../approvals/git-commands.ts';
import { NO_IDLE_COMPACTION } from './claude-env.ts';
import { crewFolderRules, guardedCrewFolders, inFolders } from '../../approvals/crew-folders.ts';
import { sparkDataReadRules } from '../../approvals/spark-data-reads.ts';
import { tempRoots } from '../../approvals/temp-dirs.ts';
import { PLANS_DIR } from '../../plans/plan-mode.ts';
import { GIT_CONTROL_GLOBS, INSTRUCTION_GLOBS } from '../../projects/path-policy.ts';
import {
  RECOMMENDED_FLOOR,
  type FlagEffect,
  type SparkFloor,
} from '../../spark-rules/floor-flags.ts';
import type { UsageReadings } from '../../providers/provider.ts';
import type { AgentCli } from './agent-cli.ts';
import {
  CLAUDE_DO_TOOLS,
  CLAUDE_GATED_TOOLS,
  CLAUDE_PLAN_TOOLS,
  CLAUDE_QUESTION_TOOLS,
  CLAUDE_READ_TOOLS,
  CLAUDE_STEP_EDIT_TOOLS,
  gatedAskRules,
  toolDenyRules,
} from './claude-tools.ts';
import {
  CODEX_DO_MODE,
  CODEX_READ_ONLY_MODE,
  codexPermissionProfiles,
  SECRET_GLOBS,
} from './codex-permissions.ts';
import { codexFeatures } from './codex-delegation.ts';
import { codexUnlistedModels } from './codex-models.ts';
import { RAW_REQUEST_MESSAGES } from './request-usage.ts';
import type { ClaudeRepoOptions, CodexRepoOptions, RepoStyle } from './repo-session.ts';
import { ZAI_EFFORTS, ZAI_MODELS, zaiLaunchEnvironment, zaiModelId } from './zai.ts';
import { customAgentDefinition } from './custom-agent-definition.ts';
import {
  CUSTOM_EFFORTS,
  CUSTOM_SLOTS,
  customEndpointLaunchEnvironment,
} from './custom-endpoint.ts';

export interface AgentLaunch {
  command: string;
  args: string[];
  env?: Record<string, string>;
  ownFolder?: boolean;
}

export function scriptLaunch(
  script: string,
  execPath: string = process.execPath,
  versions: Partial<Record<string, string>> = process.versions,
): AgentLaunch {
  const launch = { command: execPath, args: [script] };
  return versions.electron ? { ...launch, env: { ELECTRON_RUN_AS_NODE: '1' } } : launch;
}

export interface AgentOffers {
  models: readonly string[];
  efforts: readonly string[];
}

export interface AgentDefinition {
  id: ProviderId;
  name: string;
  cli: AgentCli | null;
  launch: () => AgentLaunch;
  keyEnvironment?: (apiKey: string) => Promise<Record<string, string>>;
  keyMissing?: string;
  offers?: AgentOffers;
  reportsModelAccess?: boolean;
  signsInThroughAcp?: boolean;
  unlistedModels?: (options: readonly SessionConfigOption[]) => string[];
  usedModel?: (model: string | null) => string | null;
  estimatesCost?: boolean;
  longContext?: boolean;
  summarizesThinking?: boolean;
  resolvesModelNames?: boolean;
  streamsCommandOutput?: boolean;
  inputExcludesCache?: boolean;
  usageReadings?: UsageReadings;
  windowAtResult?: boolean;
  conversationMode: string;
  readsProjectFolders: boolean;
  repoStyle: RepoStyle;
  conversationSessionMeta?: (repo?: ClaudeRepoOptions | null) => Record<string, unknown>;
  conversationEnv?: (
    workdir: string,
    browsing?: boolean,
    repo?: CodexRepoOptions | null,
    profiles?: boolean,
    floor?: SparkFloor,
    gitWrites?: Record<string, string>,
  ) => Record<string, string>;
  projectSessionMeta?: (
    extraRoots: readonly string[],
    repo?: ClaudeRepoOptions | null,
    planning?: boolean,
    commands?: boolean,
    edits?: boolean,
    home?: string | null,
  ) => Record<string, unknown>;
  doSessionMeta?: (
    extraRoots: readonly string[],
    repo?: ClaudeRepoOptions | null,
    changesProject?: boolean,
    gitControlGlobs?: readonly string[],
    home?: string | null,
  ) => Record<string, unknown>;
  probeSessionMeta?: Record<string, unknown>;
  polishSessionMeta?: Record<string, unknown>;
  askMode: string;
  doMode?: string;
  doPrimaryRootOnly?: boolean;
  resumesAcrossFolders?: boolean;
  inheritsOnlyEnvironment?: boolean;
  oneTimeAnswersOnly?: boolean;
  optionsByCategoryOnly?: boolean;
}

const CLAUDE_DO_MODE = 'default';
export const PUBLISH_ASK_RULES = ['Bash(git push:*)', 'Bash(gh:*)'] as const;

export const FORCE_PUSH_DENY_RULES = [
  'Bash(git push --force:*)',
  'Bash(git push -f:*)',
  'Bash(git push --mirror:*)',
];

export const CHAT_RUN_DENY_RULES = PUBLISH_COMMANDS.map((command) => `Bash(${command}:*)`).filter(
  (rule) => !PUBLISH_ASK_RULES.some((pattern) => pattern === rule),
);

function editRules(globs: readonly string[], extraRoots: readonly string[]): string[] {
  const underExtraRoots = extraRoots.flatMap((root) => globs.map((glob) => `/${root}/${glob}`));
  return [...globs, ...underExtraRoots].map((pattern) => `Edit(${pattern})`);
}

export function secretRules(extraRoots: readonly string[]): string[] {
  return editRules(SECRET_GLOBS, extraRoots);
}

export const GIT_CONFIG_ASK_RULE = 'Bash(git config:*)';
export const SLACKCLI_ASK_RULE = 'Bash(*slackcli*)';

function absoluteEditRules(globs: readonly string[]): string[] {
  return globs.map((glob) => `Edit(/${glob})`);
}

function floorRules(
  tools: readonly string[],
  extraRoots: readonly string[],
  gitControlGlobs: readonly string[],
  floor: SparkFloor,
  effect: Exclude<FlagEffect, null>,
): string[] {
  const gitControl = floor.gitConfig === effect;
  const globs = [
    ...(floor.instructions === effect ? INSTRUCTION_GLOBS : []),
    ...(gitControl ? GIT_CONTROL_GLOBS : []),
  ];
  const edits = tools.includes('Edit')
    ? [...editRules(globs, extraRoots), ...(gitControl ? absoluteEditRules(gitControlGlobs) : [])]
    : [];
  const shell = tools.includes('Bash');
  return [
    ...edits,
    ...(shell && gitControl ? [GIT_CONFIG_ASK_RULE] : []),
    ...(shell && effect === 'ask' && floor.slackcli ? [SLACKCLI_ASK_RULE] : []),
  ];
}

export function floorAskRules(
  tools: readonly string[],
  extraRoots: readonly string[],
  gitControlGlobs: readonly string[] = [],
  floor: SparkFloor = RECOMMENDED_FLOOR,
): string[] {
  return [
    ...(tools.includes('Bash') ? DESTRUCTIVE_ASK_RULES : []),
    ...floorRules(tools, extraRoots, gitControlGlobs, floor, 'ask'),
  ];
}

export function floorDenyRules(
  tools: readonly string[],
  extraRoots: readonly string[],
  gitControlGlobs: readonly string[] = [],
  floor: SparkFloor = RECOMMENDED_FLOOR,
): string[] {
  return floorRules(tools, extraRoots, gitControlGlobs, floor, 'deny');
}

function remoteRules(changesProject: boolean, floor: SparkFloor, effect: FlagEffect): string[] {
  return changesProject && floor.remotes === effect ? CHAT_RUN_DENY_RULES : [];
}

function unique(rules: readonly string[]): string[] {
  return [...new Set(rules)];
}

function repoTools(repo: ClaudeRepoOptions | null): string[] {
  if (!repo) return [];
  return [...(repo.skillTool ? ['Skill'] : []), ...(repo.agentTool ? ['Agent'] : [])];
}

const CONNECTOR_ASK =
  '{"hookSpecificOutput":{"hookEventName":"PreToolUse","permissionDecision":"ask"}}';
function toolServerName(name: string): string {
  return name.replace(/[^a-zA-Z0-9_-]/g, '_');
}

export function outsideServerTools(ownServers: readonly string[]): string {
  const own = [...new Set(ownServers.map(toolServerName))];
  return own.length > 0 ? `mcp__(?!(?:${own.join('|')})__).*` : 'mcp__.*';
}

function sessionHooks(repo: ClaudeRepoOptions | null): object {
  if (!repo?.connectors) return repo?.hooks ? { hooks: repo.hooks } : { disableAllHooks: true };
  const hooks = repo.hooks ?? {};
  const ask = {
    matcher: outsideServerTools(repo.connectors),
    hooks: [{ type: 'command', command: `printf '%s' '${CONNECTOR_ASK}'` }],
  };
  return { hooks: { ...hooks, PreToolUse: [...(hooks.PreToolUse ?? []), ask] } };
}

function claudeUnsavedSessionMeta(): Record<string, unknown> {
  const meta = claudeSessionMeta([], [], null);
  const claudeCode = meta.claudeCode as { options: Record<string, unknown> };
  return {
    ...meta,
    claudeCode: { ...claudeCode, options: { ...claudeCode.options, persistSession: false } },
  };
}

export function claudeSessionMeta(
  tools: readonly string[],
  extraRoots: readonly string[],
  repo: ClaudeRepoOptions | null = null,
  changesProject = false,
  allowBypass = false,
  gitControlGlobs: readonly string[] = [],
  home: string | null = null,
): Record<string, unknown> {
  const floor = repo?.floor ?? RECOMMENDED_FLOOR;
  const dataDir = browserDataDir();
  const sessionRoots = home === null ? extraRoots : [home, ...extraRoots];
  const inSparkData = dataDir !== null && sessionRoots.some((root) => inFolders(root, [dataDir]));
  const ask = unique([
    ...(repo?.askRules ?? []),
    ...gatedAskRules(tools),
    ...floorAskRules(tools, extraRoots, gitControlGlobs, floor),
    ...(changesProject ? PUBLISH_ASK_RULES : []),
    ...remoteRules(changesProject, floor, 'ask'),
  ]);
  const deny = unique([
    ...(repo?.denyRules ?? []),
    ...toolDenyRules(tools),
    ...(floor.secretEdits ? secretRules([...extraRoots, ...tempRoots()]) : []),
    ...browserDataRules(dataDir),
    ...(inSparkData ? [] : otherChatsRules(dataDir)),
    ...(inSparkData ? [] : sparkDataReadRules(dataDir, repo?.readDirs ?? guardedCrewFolders())),
    ...sparkRulesFlagRules(),
    ...crewFolderRules(),
    ...(floor.forcePush ? FORCE_PUSH_DENY_RULES : []),
    ...remoteRules(changesProject, floor, 'deny'),
    ...floorDenyRules(tools, extraRoots, gitControlGlobs, floor),
  ]);
  const allowRules = [...(repo?.allowRules ?? [])];
  const plugins = repo?.plugins ?? [];
  return {
    ...(repo?.appendPrompt ? { systemPrompt: { append: repo.appendPrompt } } : {}),
    claudeCode: {
      emitRawSDKMessages: RAW_REQUEST_MESSAGES,
      options: {
        tools: [...tools, ...repoTools(repo)],
        disallowedTools: deny,
        settingSources: [],
        promptSuggestions: false,
        env: NO_IDLE_COMPACTION,
        ...(plugins.length > 0
          ? { plugins: plugins.map((path) => ({ type: 'local', path, skipMcpDiscovery: true })) }
          : {}),
        allowDangerouslySkipPermissions: allowBypass,
        settings: {
          ...(repo?.redirects?.commands ?? {}),
          ...(repo?.redirects && Object.keys(repo.redirects.env).length > 0
            ? { env: repo.redirects.env }
            : {}),
          ...sessionHooks(repo),
          disableSkillShellExecution: repo?.skillShell !== true,
          disableClaudeAiConnectors: !repo?.connectors,
          plansDirectory: PLANS_DIR,
          permissions: {
            deny,
            ...(ask.length > 0 ? { ask } : {}),
            ...(allowRules.length > 0 ? { allow: allowRules } : {}),
            additionalDirectories: [...tempRoots(), ...(repo?.readDirs ?? guardedCrewFolders())],
            blockReadsOutsideWorkingDirectories: inSparkData,
            ...(allowBypass ? {} : { disableBypassPermissionsMode: 'disable' }),
          },
        },
        strictMcpConfig: !repo?.connectors,
      },
    },
  };
}

export function codexConfig(
  browsing: boolean,
  repo: CodexRepoOptions | null,
  profiles = true,
  floor: SparkFloor = RECOMMENDED_FLOOR,
  gitWrites: Record<string, string> = {},
): object {
  return {
    features: {
      ...codexFeatures(browsing),
      ...(repo?.solo ? { multi_agent: false, multi_agent_v2: false } : {}),
    },
    ...(profiles
      ? {
          default_permissions: CODEX_READ_ONLY_MODE,
          permissions: codexPermissionProfiles(
            browserDataDir(),
            floor.secretEdits,
            undefined,
            gitWrites,
          ),
        }
      : {}),
    ...(repo && !repo.agentsMd ? { project_doc_max_bytes: 0 } : {}),
    ...(repo?.developerInstructions ? { developer_instructions: repo.developerInstructions } : {}),
    ...(repo && !repo.skills ? { skills: { include_instructions: false } } : {}),
  };
}

function codexEnv(
  workdir: string,
  browsing = false,
  repo: CodexRepoOptions | null = null,
  profiles = true,
  floor: SparkFloor = RECOMMENDED_FLOOR,
  gitWrites: Record<string, string> = {},
): Record<string, string> {
  return {
    INITIAL_AGENT_MODE: CODEX_READ_ONLY_MODE,
    CODEX_ACP_PROMPT_SUGGESTIONS: 'false',
    TMPDIR: workdir,
    CODEX_CONFIG: JSON.stringify(codexConfig(browsing, repo, profiles, floor, gitWrites)),
  };
}

const require = createRequire(import.meta.url);

function packageBin(packageName: string): AgentLaunch {
  const manifestPath = require.resolve(`${packageName}/package.json`);
  const manifest = JSON.parse(readFileSync(manifestPath, 'utf8')) as {
    bin: string | Record<string, string>;
  };
  const bin = typeof manifest.bin === 'string' ? manifest.bin : Object.values(manifest.bin)[0];
  if (!bin) throw new Error(`${packageName} has no executable.`);
  return scriptLaunch(join(dirname(manifestPath), bin));
}

const claudeSessions = {
  repoStyle: 'claude',
  resumesAcrossFolders: true,
  conversationMode: 'default',
  askMode: 'default',
  doMode: CLAUDE_DO_MODE,
  usageReadings: 'start_and_end',
  windowAtResult: true,
  readsProjectFolders: true,
  conversationSessionMeta: (repo?: ClaudeRepoOptions | null) =>
    claudeSessionMeta(CLAUDE_QUESTION_TOOLS, [], repo ?? null),
  probeSessionMeta: claudeSessionMeta([], [], null, false, true),
  polishSessionMeta: claudeUnsavedSessionMeta(),
  projectSessionMeta: (
    extraRoots: readonly string[],
    repo?: ClaudeRepoOptions | null,
    planning = false,
    commands = false,
    edits = false,
    home: string | null = null,
  ) =>
    claudeSessionMeta(
      [
        ...CLAUDE_READ_TOOLS,
        ...(commands ? CLAUDE_GATED_TOOLS : []),
        ...(planning ? CLAUDE_PLAN_TOOLS : []),
        ...(edits ? CLAUDE_STEP_EDIT_TOOLS : []),
        ...CLAUDE_QUESTION_TOOLS,
      ],
      extraRoots,
      repo ?? null,
      false,
      false,
      [],
      home,
    ),
  doSessionMeta: (
    extraRoots: readonly string[],
    repo?: ClaudeRepoOptions | null,
    changesProject = false,
    gitControlGlobs: readonly string[] = [],
    home: string | null = null,
  ) =>
    claudeSessionMeta(
      CLAUDE_DO_TOOLS,
      extraRoots,
      repo ?? null,
      changesProject,
      true,
      gitControlGlobs,
      home,
    ),
} satisfies Partial<AgentDefinition>;

const CLAUDE_ACP = '@agentclientprotocol/claude-agent-acp';
export const HIDE_CLAUDE_AUTH = '--hide-claude-auth';

function keyedClaudeLaunch(): AgentLaunch {
  const launch = packageBin(CLAUDE_ACP);
  return { ...launch, args: [...launch.args, HIDE_CLAUDE_AUTH] };
}

export function supportsDo(definition: AgentDefinition): boolean {
  return definition.doSessionMeta !== undefined || definition.doMode !== undefined;
}

export const agentDefinitions: Record<ProviderId, AgentDefinition> = {
  claude: {
    id: 'claude',
    name: 'Claude',
    cli: 'claude',
    launch: () => packageBin(CLAUDE_ACP),
    ...claudeSessions,
    longContext: true,
    summarizesThinking: true,
    resolvesModelNames: true,
    reportsModelAccess: true,
  },
  codex: {
    id: 'codex',
    name: 'Codex',
    cli: 'codex',
    launch: () => packageBin('@agentclientprotocol/codex-acp'),
    repoStyle: 'codex',
    resumesAcrossFolders: true,
    conversationMode: CODEX_READ_ONLY_MODE,
    askMode: CODEX_READ_ONLY_MODE,
    readsProjectFolders: true,
    conversationEnv: codexEnv,
    doMode: CODEX_DO_MODE,
    doPrimaryRootOnly: true,
    streamsCommandOutput: true,
    inputExcludesCache: true,
    reportsModelAccess: true,
    unlistedModels: codexUnlistedModels,
  },
  zai: {
    id: 'zai',
    name: 'Z.ai (GLM)',
    cli: 'claude',
    launch: keyedClaudeLaunch,
    ...claudeSessions,
    keyEnvironment: (apiKey) => zaiLaunchEnvironment(apiKey),
    offers: { models: ZAI_MODELS.map((model) => model.slot), efforts: ZAI_EFFORTS },
    usedModel: zaiModelId,
    estimatesCost: true,
  },
  custom: {
    id: 'custom',
    name: 'Custom endpoint',
    cli: 'claude',
    launch: keyedClaudeLaunch,
    ...claudeSessions,
    keyEnvironment: (secret) => customEndpointLaunchEnvironment(secret),
    keyMissing: 'The custom endpoint has no stored settings. Connect it again in Settings.',
    offers: { models: CUSTOM_SLOTS, efforts: CUSTOM_EFFORTS },
    estimatesCost: true,
  },
  acp: customAgentDefinition,
};
