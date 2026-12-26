import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import * as acp from '@agentclientprotocol/sdk/unstable';
import { ProviderError, type ProviderCapabilityReport } from '../../providers/provider.ts';
import type { SecretStore } from '../../setup/secrets.ts';
import type { AgentDefinition, AgentLaunch } from './agents.ts';
import { startAgentProcess, type AgentProcess } from './agent-process.ts';
import { agentEnvironment } from './agent-env.ts';
import { cliEnvironment, type CliLocator } from './agent-cli.ts';
import { prepareCodexLaunch } from './codex-launch.ts';
import type { ProviderAccount } from '@spark-outpost/contracts';
import { assertSignedIn, AUTH_STATUS_METHOD, parseAuthStatus } from './auth-status.ts';
import {
  capabilitiesFrom,
  offeredCapabilities,
  reportedAccess,
  sessionCapabilities,
} from './capabilities.ts';
import { fastOptionOf } from './fast-option.ts';
import { categorizedOnly, findOption } from './session-config.ts';
import { readCodexModelFacts } from './codex-model-facts.ts';
import { CLIENT_CAPABILITIES, CLIENT_INFO, SIGN_IN_CAPABILITIES } from './client-info.ts';
import { assertProtocolVersion, toProviderError } from './errors.ts';
import { claudeCliDelivery } from './cli-version.ts';
import { deleteQuietly } from './session-open.ts';
import { withCliDelivery } from './session-request-meta.ts';
import { readSessionOptions, type OfferedOptions } from './session-options.ts';
import { shareWithAgent } from '../../hosted/agent-user.ts';

export interface ProbeOptions {
  acpV2?: boolean;
  launch?: AgentLaunch;
  locateCli?: CliLocator;
  env?: Record<string, string>;
  secrets?: Pick<SecretStore, 'get'>;
  timeoutMs?: number;
  authenticate?: string;
  signal?: AbortSignal;
  initialized?: (init: acp.InitializeResponse) => void;
  offered?: (options: acp.SessionConfigOption[]) => void;
  opensSession?: boolean;
  optionsWaitMs?: number;
}

const DEFAULT_TIMEOUT_MS = 45_000;
const ACCOUNT_WAIT_MS = 400;

function stopped(signal: AbortSignal | undefined): Promise<never> {
  const promise = new Promise<never>((_, reject) => {
    const stop = () => reject(new ProviderError('Stopped.'));
    if (signal?.aborted) stop();
    else signal?.addEventListener('abort', stop, { once: true });
  });
  promise.catch(() => undefined);
  return promise;
}

type WithAccess = (
  report: ProviderCapabilityReport,
  initial: readonly acp.SessionConfigOption[],
) => Promise<ProviderCapabilityReport>;

async function readReport(
  ctx: acp.ClientContext,
  session: acp.NewSessionResponse,
  withAccess: WithAccess,
  fastOption: string | undefined,
  shown: (options: acp.SessionConfigOption[]) => acp.SessionConfigOption[],
): Promise<ProviderCapabilityReport> {
  const report = sessionCapabilities(session, fastOption);
  const initial = session.configOptions ?? [];
  if (report.efforts.length > 0) return withAccess(report, initial);
  const modelOption = findOption(initial, 'model');
  if (!modelOption) return withAccess(report, initial);
  const efforts = new Map(report.efforts.map((effort) => [effort.id, effort]));
  const fast = [...(report.fast ?? [])];
  for (const model of report.models) {
    if (model.id === report.defaultModel) continue;
    const response = await ctx.request(acp.methods.agent.session.setConfigOption, {
      sessionId: session.sessionId,
      configId: modelOption.id,
      value: model.id,
    });
    const visited = capabilitiesFrom(shown(response.configOptions), undefined, fastOption);
    for (const effort of visited.efforts) {
      if (!efforts.has(effort.id)) efforts.set(effort.id, effort);
    }
    fast.push(...(visited.fast ?? []));
  }
  const seen = fast.length > 0 ? { fast } : {};
  return withAccess({ ...report, efforts: [...efforts.values()], ...seen }, initial);
}

function reportWithoutSession(
  offered: OfferedOptions | null,
  fastOption: string | undefined,
  shown: (options: acp.SessionConfigOption[]) => acp.SessionConfigOption[],
): { report: ProviderCapabilityReport; initial: acp.SessionConfigOption[] } | null {
  if (!offered) return null;
  const initial = shown(offered.configOptions ?? []);
  const report = sessionCapabilities({ ...offered, configOptions: initial }, fastOption);
  return report.models.length > 0 && report.efforts.length > 0 ? { report, initial } : null;
}

export async function probeCapabilities(
  definition: AgentDefinition,
  options: ProbeOptions = {},
): Promise<ProviderCapabilityReport> {
  const workdir = await mkdtemp(join(tmpdir(), 'spark-outpost-probe-'));
  await shareWithAgent(workdir);
  let agent: AgentProcess | null = null;
  const timer = new AbortController();
  try {
    const located = options.launch ? {} : await cliEnvironment(definition, options.locateCli);
    const { cli, profiles } = located.CODEX_PATH
      ? await prepareCodexLaunch(located, workdir, false)
      : { cli: located, profiles: true };
    const env = {
      ...(await agentEnvironment({ ...options, definition, codexProfiles: profiles }, workdir)),
      ...cli,
    };
    const catalog = located.CODEX_PATH
      ? readCodexModelFacts(located.CODEX_PATH)
      : Promise.resolve(null);
    const delivery = await claudeCliDelivery(located);
    agent = startAgentProcess(null, options.launch ?? definition.launch(), workdir, env, {
      acpV2: options.acpV2,
    });
    const running = agent;
    let account: ProviderAccount | null = null;
    const client = acp
      .client(CLIENT_INFO)
      .onNotification(AUTH_STATUS_METHOD, parseAuthStatus, (notified) => {
        account = notified.params ?? account;
      });
    const withAccess: WithAccess = async (report, initial) => {
      if (definition.reportsModelAccess && account === null) await delay(ACCOUNT_WAIT_MS);
      const offered = offeredCapabilities(report, definition.offers);
      const access = reportedAccess(definition, initial);
      return { ...offered, access: { ...access, account: access.reported ? account : null } };
    };
    const read = client.connectWith(running.stream, async (ctx) => {
      const init = await ctx.request<acp.InitializeResponse, acp.InitializeRequest>(
        acp.methods.agent.initialize,
        {
          protocolVersion: acp.PROTOCOL_VERSION,
          clientCapabilities: definition.signsInThroughAcp
            ? SIGN_IN_CAPABILITIES
            : CLIENT_CAPABILITIES,
          clientInfo: CLIENT_INFO,
        },
      );
      assertProtocolVersion(definition.name, init);
      options.initialized?.(init);
      if (options.authenticate !== undefined) {
        await ctx.request(acp.methods.agent.authenticate, { methodId: options.authenticate });
      }
      if (definition.signsInThroughAcp) await assertSignedIn(ctx, init, definition.name);
      const request = withCliDelivery(
        {
          cwd: workdir,
          mcpServers: [],
          _meta: definition.probeSessionMeta ?? definition.conversationSessionMeta?.() ?? null,
        },
        delivery,
      );
      const shown = (offered: acp.SessionConfigOption[]) =>
        definition.optionsByCategoryOnly ? categorizedOnly(offered) : offered;
      const fastOption = fastOptionOf(definition.id) ?? undefined;
      const withFacts = async (reading: Promise<ProviderCapabilityReport>) => {
        const [report, facts] = await Promise.all([reading, catalog]);
        return facts ? { ...report, facts } : report;
      };
      const unopened = options.opensSession
        ? null
        : reportWithoutSession(
            await readSessionOptions(ctx, init, request, options.optionsWaitMs),
            fastOption,
            shown,
          );
      if (unopened) {
        options.offered?.(unopened.initial);
        return withFacts(withAccess(unopened.report, unopened.initial));
      }
      const session = await ctx.request(acp.methods.agent.session.new, request);
      const seen = { ...session, configOptions: shown(session.configOptions ?? []) };
      options.offered?.(seen.configOptions);
      try {
        return await withFacts(readReport(ctx, seen, withAccess, fastOption, shown));
      } finally {
        await deleteQuietly(ctx, init, session.sessionId);
      }
    });
    const timeout = delay(options.timeoutMs ?? DEFAULT_TIMEOUT_MS, undefined, {
      signal: timer.signal,
    }).then(() => {
      const unfinished = options.authenticate === undefined ? 'report its models' : 'sign in';
      throw new ProviderError(`${definition.name} took too long to ${unfinished}.`);
    });
    timeout.catch(() => undefined);
    return await Promise.race([read, running.exited, timeout, stopped(options.signal)]);
  } catch (error) {
    throw toProviderError(definition.name, error, agent?.stderrTail() ?? '');
  } finally {
    timer.abort();
    await agent?.kill();
    await rm(workdir, { recursive: true, force: true });
  }
}
