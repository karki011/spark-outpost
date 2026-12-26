import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { agentEnvironment } from './agent-env.ts';
import { agentDefinitions } from './agents.ts';
import { CODEX_DO_MODE, codexPermissionProfiles } from './codex-permissions.ts';
import { inheritedEnvironment } from './inherited-env.ts';

describe('the codex-acp patch', () => {
  const require = createRequire(import.meta.url);
  const manifest = require.resolve('@agentclientprotocol/codex-acp/package.json');
  const source = readFileSync(join(dirname(manifest), 'dist/index.js'), 'utf8');
  const block = (marker: string) => {
    const start = source.indexOf(marker);
    expect(start).toBeGreaterThan(-1);
    return source.slice(start, source.indexOf(');', start));
  };
  const modeList = () => {
    const start = source.indexOf('  static all({');
    expect(start).toBeGreaterThan(-1);
    return source.slice(start, source.indexOf('  static find(', start));
  };

  it('waits for sub-agents without a timer of its own', () => {
    const wait = source.slice(source.indexOf('async wait(signal, timeoutMs ='));
    expect(source).toContain('static DEFAULT_WAIT_TIMEOUT_MS = Number.POSITIVE_INFINITY;');
    expect(source).not.toContain('DEFAULT_WAIT_TIMEOUT_MS = 10 * 60 * 1e3');
    expect(wait.slice(0, wait.indexOf('async finishOutstanding('))).toContain(
      'Number.isFinite(remainingMs) ? setTimeout(',
    );
  });

  it('starts a message as its own turn while a finished prompt only waits for sub-agents', () => {
    const steer = source.slice(
      source.indexOf('async tryInjectSteeringRequest('),
      source.indexOf('async startFollowUpTurn('),
    );
    expect(steer).toContain('await this.startFollowUpTurn(params, clientUserMessageId)');
    expect(steer.indexOf('startFollowUpTurn')).toBeLessThan(steer.indexOf('noRunningTurn'));
    const settle = source.slice(
      source.indexOf('const settleWithFollowUps = async'),
      source.indexOf('const finishModelTurn = async'),
    );
    expect(settle).toContain(
      'waitForNativeSubagents(subagentWaitSignal), questionsSettled]), followUp]',
    );
    expect(settle).toContain('await runFollowUpTurn(offered)');
    expect(source).toContain('const turn = await settleWithFollowUps(completedTurn);');
  });

  describe('a follow-up turn', () => {
    type Started = (turnId: string) => void;
    function followUp(sendPrompt: (started: Started) => Promise<object | null>) {
      const from = source.indexOf('const runFollowUpTurn = async');
      const to = source.indexOf('const settleWithFollowUps = async', from);
      expect(from).toBeGreaterThan(-1);
      expect(to).toBeGreaterThan(from);
      const activePrompt = {
        cancelRequested: false,
        currentTurn: null,
        closeSignal: new Promise(() => undefined),
        interactionSignal: new AbortController().signal,
      };
      const interruptLateStartedTurn = vi.fn();
      const settleStarted = vi.fn();
      const server = {
        runOnAppServer: (_generation: unknown, _client: unknown, run: () => unknown) => run(),
        promptShouldStop: () => false,
        turnModeOf: () => null,
        cancelBeforeTurnStarted: () => new Promise(() => undefined),
        interruptLateStartedTurn,
      };
      const run = new Function(
        'activePrompt',
        'promptClient',
        `const params = { sessionId: 's' }, sessionState = { currentModelId: 'm' };
        const promptGeneration = 0, disableSummary = false, logger = { error() {} };
        const ModelId = { fromString: (id) => id }, resolveServiceTier = () => null;
        const applyLateModeChange = () => {};
        let promptNotificationsActive = false;
        ${source.slice(from, to)}
        return runFollowUpTurn;`,
      ).call(server, activePrompt, {
        sendPrompt: (...args: unknown[]) => sendPrompt(args[6] as Started),
      }) as (offer: object) => Promise<object | null | undefined>;
      return {
        activePrompt,
        interruptLateStartedTurn,
        settleStarted,
        run: () => run({ request: {}, clientUserMessageId: 'u', settleStarted }),
      };
    }

    it('says that the message was taken once its turn starts', async () => {
      const turn = followUp(async (started) => {
        started('t2');
        return { turn: { status: 'completed' } };
      });
      expect(await turn.run()).toEqual({ turn: { status: 'completed' } });
      expect(turn.settleStarted.mock.calls[0]).toEqual([true]);
      expect(turn.interruptLateStartedTurn).not.toHaveBeenCalled();
    });

    it('says that the message was not taken when its turn cannot start', async () => {
      const turn = followUp(async () => {
        throw new Error('refused');
      });
      expect(await turn.run()).toBeUndefined();
      expect(turn.settleStarted.mock.calls).toEqual([[false]]);
    });

    it('interrupts a turn that starts after Stop, and does not take the message', async () => {
      const turn = followUp(async (started) => {
        turn.activePrompt.cancelRequested = true;
        started('t2');
        return { turn: { status: 'interrupted' } };
      });
      expect(await turn.run()).toEqual({ turn: { status: 'interrupted' } });
      expect(turn.interruptLateStartedTurn.mock.calls[0]?.[1]).toMatchObject({ turnId: 't2' });
      expect(turn.settleStarted.mock.calls).toEqual([[false]]);
    });
  });

  it("reports each sub-agent's tokens, turns and model when it ends", () => {
    expect(source).toContain(
      'if (reporting) reporting.usage = notification.params.tokenUsage?.total;',
    );
    expect(source).toContain('if (starting) starting.turns = (starting.turns ?? 0) + 1;');
    expect(source).toContain(
      '_meta: { codex: { usage: child.usage, turns: child.turns, model: this.modelOf(child) } }',
    );
  });

  it("gives a sub-agent its parent's model when its spawn names none", () => {
    expect(source).toContain('model: this.modelOf(child)');
    const modelOf = source.slice(source.indexOf('  modelOf(child) {'));
    const body = modelOf.slice(0, modelOf.indexOf('\n  }'));
    expect(body).toContain('this.children.get(current.parentThreadId)');
    expect(body).toContain('this.rootModels?.()?.currentModel');
  });

  it('makes read-only a readOnly sandbox', () => {
    const mode = block('static ReadOnly = new _AgentMode(');
    expect(mode).toContain('type: "readOnly"');
    expect(mode).not.toContain('workspaceWrite');
  });

  it('sends Full access shell operations through the user gate', () => {
    expect(block('static AgentFullAccess =')).toContain('"untrusted"');
  });

  it('adds an ask-every-action mode: untrusted, user-reviewed, sandboxed without network', () => {
    const mode = block('static AskEveryAction = new _AgentMode(');
    expect(mode).toContain(`"${CODEX_DO_MODE}"`);
    expect(mode).toContain('"untrusted"');
    expect(mode).toContain('"user"');
    expect(mode).toContain('type: "workspaceWrite"');
    expect(mode).toContain('networkAccess: false');
    expect(mode).toContain('excludeSlashTmp: true');
    expect(modeList()).toMatch(/_AgentMode\.ReadOnly,\s+_AgentMode\.AskEveryAction,/);
  });

  it('gives every Codex mode a permission profile, so no turn falls back to a bare sandbox', async () => {
    const modes = modeList();
    const profiles = codexPermissionProfiles();
    const ids = [...source.matchAll(/static (\w+) = new _AgentMode\(\s*"([^"]+)"/g)].map(
      (match) => match[2]!,
    );
    const offered = ids.filter((id) => id !== 'external-sandbox');
    expect(offered).toHaveLength(5);
    for (const id of offered) expect(profiles).toHaveProperty(id);
    expect(modes).toContain('_AgentMode.AgentFullAccess');
    expect(modes).toContain(
      'if (process.env["CODEX_ACP_EXTERNAL_SANDBOX"] === "true" && _AgentMode.ExternalSandbox.isAllowedBy(',
    );
    const launch = await agentEnvironment(
      {
        definition: agentDefinitions.codex,
        env: { PATH: '/bin', CODEX_HOME: '/nonexistent', CODEX_ACP_EXTERNAL_SANDBOX: 'true' },
      },
      '/nonexistent',
    );
    expect(launch).not.toHaveProperty('CODEX_ACP_EXTERNAL_SANDBOX');
    expect(inheritedEnvironment({ CODEX_ACP_EXTERNAL_SANDBOX: 'true' })).toEqual({});
  });

  it("offers no mode for a Codex permission profile, which would skip Spark's own profile", () => {
    const modes = modeList();
    const list = modes.slice(modes.indexOf('const modes = ['));
    expect(list).not.toContain('profileModes');
    expect(list.slice(0, list.indexOf('];'))).toMatch(/AgentFullAccess\s*$/);
  });

  it('selects the named profile for a turn instead of the legacy sandbox policy', () => {
    const method = source.slice(
      source.indexOf('  turnSandbox(agentMode) {'),
      source.indexOf('  async setCollaborationMode('),
    );
    const functionSource = (marker: string) =>
      source.slice(source.indexOf(marker), source.indexOf('\n}\n', source.indexOf(marker)) + 3);
    const helpers = [
      functionSource('function isJsonObject4('),
      functionSource('function sessionPermissionSettings('),
    ].join('\n');
    const Client = new Function(
      `${helpers}\nreturn class { constructor(config) { this.config = config; }\n${method}\n};`,
    )() as new (config: object) => {
      turnSandbox: (mode: object) => Record<string, unknown>;
      modePermissionSettings: (mode: object | null, cwd: string) => Record<string, unknown>;
    };
    const sandboxPolicy = { type: 'dangerFullAccess' };
    const asked = { approvalPolicy: 'untrusted', approvalsReviewer: 'user' };
    const mode = {
      id: 'agent-full-access',
      sandboxPolicy,
      permissionSettings: { ...asked, sandboxPolicy },
    };
    const configured = new Client({ permissions: codexPermissionProfiles() });
    expect(configured.turnSandbox(mode)).toEqual({ permissions: 'agent-full-access' });
    expect(new Client({}).turnSandbox(mode)).toEqual({ sandboxPolicy });
    expect(configured.modePermissionSettings(mode, '/camp')).toEqual({
      ...asked,
      permissions: 'agent-full-access',
    });
    expect(new Client({}).modePermissionSettings(mode, '/camp')).toEqual({
      ...asked,
      sandboxPolicy,
    });
    expect(configured.modePermissionSettings(null, '/camp')).toBeUndefined();
    expect(source).toContain('...this.modePermissionSettings(agentMode, cwd, resolvedCwd),');
    expect(source).toContain(
      'threadSettingsUpdate({ threadId: sessionId, ...this.modePermissionSettings(mode, cwd, resolvedCwd) })',
    );
    expect(source.split('...sessionPermissionSettings(')).toHaveLength(1);
  });

  it('marks session roots untrusted so a repo’s .codex/config.toml is never loaded', () => {
    const config = source.slice(
      source.indexOf('function sessionWorkspaceConfig('),
      source.indexOf('function optionReader('),
    );
    expect(config).toContain('trust_level: "untrusted"');
    expect(source).not.toContain('trust_level: "trusted"');
  });

  it('keeps CODEX_CONFIG mcp_servers next to ACP servers so user-level ones stay off', () => {
    const config = source.slice(
      source.indexOf('async createSessionConfig('),
      source.indexOf('async getConfigMcpServerNames('),
    );
    expect(config).toContain(
      'const serverConfigs = new Map(isJsonObject4(localServers) ? Object.entries(localServers) : []);',
    );
    expect(config).toContain('mcp_servers: Object.fromEntries(serverConfigs)');
  });

  it('reports the whole turn’s tokens, not only the last model request', () => {
    expect(source).not.toContain('buildPromptUsage(sessionState.lastTokenUsage)');
    const from = source.indexOf('var ZERO_TOKEN_COUNT');
    const classAt = source.indexOf('var PromptTokenUsage = class {');
    expect(from).toBeGreaterThan(-1);
    expect(classAt).toBeGreaterThan(from);
    interface PromptUsage {
      usage(): Record<string, number> | null;
    }
    const classes = new Function(
      `${source.slice(from, source.indexOf('\n};', classAt) + 3)}\nreturn { ThreadTokenUsage, PromptTokenUsage };`,
    )() as {
      ThreadTokenUsage: new (start: object | null) => {
        observeModelOutput(): void;
        observe(total: object, last: object, prompt: PromptUsage): boolean;
      };
      PromptTokenUsage: new () => PromptUsage;
    };
    const usage = (input: number, cached: number, output: number) => ({
      totalTokens: input + output,
      inputTokens: input,
      cachedInputTokens: cached,
      cacheWriteInputTokens: 0,
      outputTokens: output,
      reasoningOutputTokens: 0,
    });
    const thread = new classes.ThreadTokenUsage(usage(400, 320, 40));
    const turn = new classes.PromptTokenUsage();
    thread.observeModelOutput();
    thread.observe(usage(500, 400, 50), usage(100, 80, 10), turn);
    thread.observe(usage(620, 500, 55), usage(120, 100, 5), turn);
    thread.observe(usage(620, 500, 55), usage(120, 100, 5), turn);
    expect(turn.usage()).toMatchObject({
      inputTokens: 220,
      cachedInputTokens: 180,
      outputTokens: 15,
    });
  });

  it('offers decline before cancel for commands and file changes', () => {
    const commands = source.slice(
      source.indexOf('function commandDecisionOptions(params) {'),
      source.indexOf('function permissionOptionOrder('),
    );
    expect(commands).toContain('decisions.splice(');
    expect(commands).toContain('"decline"');
    const files = source.slice(
      source.indexOf('function fileChangeDecisionOptions()'),
      source.indexOf('function permissionProfileOptions()'),
    );
    expect(files.indexOf('ApprovalOptionId.Decline')).toBeGreaterThan(-1);
    expect(files.indexOf('ApprovalOptionId.Decline')).toBeLessThan(
      files.indexOf('ApprovalOptionId.Cancel'),
    );
  });

  it('says that a command approved on a card was left running, though it started without a process', async () => {
    const start = source.indexOf('var LIVE_POLL_MS');
    const end = source.indexOf('// src/CodexSessionCompactions.ts', start);
    expect(start).toBeGreaterThan(-1);
    expect(end).toBeGreaterThan(start);
    const BackgroundTasks = new Function(
      'JETBRAINS_META_KEY',
      'AIR_META_KEY',
      'AIR_ASYNC_TASKS_KEY',
      'AIR_ASYNC_TASKS_BACKGROUNDED_KEY',
      `${source.slice(start, end)}\nreturn CodexBackgroundTasks;`,
    )('jetbrains', 'air', 'asyncTasks', 'backgrounded') as new (
      enabled: boolean,
      rootSessionId: string,
      appServer: object,
      session: object,
    ) => {
      handleNotification(notification: object, sessionId: string): Promise<void>;
    };
    const updates: { sessionUpdate: string; toolCallId?: string }[] = [];
    let listed: object[] = [];
    const tasks = new BackgroundTasks(
      true,
      'root',
      {
        backgroundTerminalPages: async function* () {
          yield listed;
        },
      },
      { update: async (update: (typeof updates)[number]) => void updates.push(update) },
    );
    const started = (item: object) =>
      tasks.handleNotification(
        { method: 'item/started', params: { threadId: 'root', turnId: 't', item } },
        'root',
      );
    const command = { id: 'c', command: 'sh slow.sh', cwd: '/camp' };
    await started({ ...command, type: 'commandExecution', processId: null });
    expect(updates).toEqual([]);
    listed = [{ ...command, itemId: 'c', processId: '7' }];
    await started({ id: 'w', type: 'collabAgentToolCall' });
    await vi.waitFor(() =>
      expect(updates).toMatchObject([
        { sessionUpdate: 'tool_call_update', toolCallId: 'c' },
        { sessionUpdate: 'async_task_spawned', toolCallId: 'c' },
      ]),
    );
  });
});
