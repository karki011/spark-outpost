import { accessSync, constants, statSync } from 'node:fs';
import { envValue, pathDirectories } from '../../../terminal/windows-cli.ts';
import path from 'node:path';
import { approvalOptionSchema } from '@spark-outpost/contracts';
import * as v2 from '@agentclientprotocol/sdk/experimental/v2/unstable';
import { objectFields } from '../object-fields.ts';
import { CANCELLED } from '../one-time-answers.ts';
import { fromV2ToolCall } from './tool-call.ts';

export type Fields = Record<string, unknown>;

function initialize(params: Fields): Fields {
  const client = objectFields(params.clientCapabilities);
  const auth = objectFields(client.auth);
  return {
    ...params,
    protocolVersion: v2.PROTOCOL_VERSION,
    info: params.clientInfo,
    capabilities: {
      ...(auth.terminal === true ? { auth: { terminal: {} } } : {}),
      elicitation: client.elicitation,
      _meta: client._meta,
    },
  };
}

function authMethods(value: unknown): Fields[] {
  if (!Array.isArray(value)) return [];
  const methods: Fields[] = [];
  for (const method of value) {
    if (v2.AuthMethod.isTerminal(method)) {
      const { methodId, env, ...rest } = method;
      methods.push({
        ...rest,
        id: methodId,
        ...(env && { env: Object.fromEntries(env.map(({ name, value }) => [name, value])) }),
      });
    } else if (v2.AuthMethod.isAgent(method)) {
      const { methodId, name, description, _meta } = method;
      methods.push({ id: methodId, name, description, _meta });
    }
  }
  return methods;
}

export function advertised(value: unknown): boolean {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function initialized(result: Fields): Fields {
  const { session, auth, quota, providers, _meta } = objectFields(result.capabilities);
  const { prompt, mcp, ...features } = objectFields(session);
  const input = objectFields(prompt);
  const servers = objectFields(mcp);
  return {
    protocolVersion: 1,
    agentInfo: result.info,
    authMethods: authMethods(result.authMethods),
    agentCapabilities: {
      ...(advertised(auth) && { auth }),
      ...(advertised(quota) && { quota }),
      ...(advertised(providers) && { providers }),
      _meta,
      sessionCapabilities: {
        ...Object.fromEntries(
          ['additionalDirectories', 'delete', 'fork', 'systemPrompt', 'options', 'title', '_meta']
            .filter((key) => advertised(features[key]))
            .map((key) => [key, features[key]]),
        ),
        list: {},
        resume: {},
        close: {},
      },
      promptCapabilities: {
        image: advertised(input.image),
        audio: advertised(input.audio),
        embeddedContext: advertised(input.embeddedContext),
      },
      mcpCapabilities: {
        http: advertised(servers.http),
        acp: advertised(servers.acp),
        _meta: { sparkV2Stdio: advertised(servers.stdio) },
      },
    },
    _meta: { ...objectFields(result._meta), steering: { supported: true } },
  };
}

export function fromV2ConfigOptions(value: unknown): Fields[] {
  if (!Array.isArray(value)) return [];
  const options: Fields[] = [];
  for (const item of value) {
    if (v2.SessionConfigOption.isSelect(item)) {
      const { configId, options: entries, ...rest } = item;
      const choices = entries.map((entry) => {
        if (!('groupId' in entry)) return entry;
        const { groupId, ...group } = entry;
        return { ...group, group: groupId };
      });
      options.push({ ...rest, id: configId, options: choices });
    } else if (v2.SessionConfigOption.isBoolean(item)) {
      const { configId, ...rest } = item;
      options.push({ ...rest, id: configId });
    }
  }
  return options;
}

function configValue(params: Fields) {
  return { ...params, type: typeof params.value === 'boolean' ? 'boolean' : 'id' };
}

function stdioCommand(server: Fields, cwd: unknown, env: NodeJS.ProcessEnv): string {
  const { command, name } = server;
  if (typeof command === 'string' && command) {
    if (path.isAbsolute(command)) return command;
    const windows = process.platform === 'win32';
    const relative = command.includes('/') || (windows && command.includes('\\'));
    const dirs = relative
      ? [cwd]
      : windows
        ? pathDirectories(env)
        : (env.PATH ?? '').split(path.delimiter);
    const extensions =
      windows && !path.extname(command)
        ? (envValue(env, 'PATHEXT') || '.EXE;.CMD;.BAT;.COM').split(';')
        : [''];
    for (const dir of dirs) {
      if (typeof dir !== 'string' || !path.isAbsolute(dir)) continue;
      for (const ext of extensions) {
        const file = path.resolve(dir, command + ext);
        try {
          if (!statSync(file).isFile()) continue;
          accessSync(file, constants.X_OK);
          return file;
        } catch {
          continue;
        }
      }
    }
  }
  throw new Error(
    `Cannot find the executable for MCP server "${name}". Check the command and agent PATH.`,
  );
}

function sessionParams(params: Fields, env: NodeJS.ProcessEnv): Fields {
  const { mcpServers, configOptions } = params;
  return {
    ...params,
    ...(Array.isArray(mcpServers) && {
      mcpServers: mcpServers.map((server) =>
        server.type && server.type !== 'stdio'
          ? server
          : { ...server, type: 'stdio', command: stdioCommand(server, params.cwd, env) },
      ),
    }),
    ...(Array.isArray(configOptions) && { configOptions: configOptions.map(configValue) }),
  };
}

export function toV2Request(
  method: string,
  params: Fields,
  env: NodeJS.ProcessEnv = process.env,
): { method: string; params: Fields } {
  switch (method) {
    case 'initialize':
      return { method, params: initialize(params) };
    case 'authenticate':
      return { method: 'auth/login', params };
    case 'logout':
      return { method: 'auth/logout', params };
    case 'session/load':
      return {
        method: 'session/resume',
        params: { ...sessionParams(params, env), replayFrom: { type: 'start' } },
      };
    case 'session/new':
    case 'session/resume':
    case 'session/fork':
    case 'session/options':
      return { method, params: sessionParams(params, env) };
    case 'session/set_config_option':
      return { method, params: configValue(params) };
    default:
      return { method, params };
  }
}

export function fromV2Result(method: string, result: Fields, _params: Fields): Fields {
  switch (method) {
    case 'initialize':
      return initialized(result);
    case 'session/new':
    case 'session/load':
    case 'session/resume':
    case 'session/fork':
    case 'session/options':
    case 'session/set_config_option':
      return { ...result, configOptions: fromV2ConfigOptions(result.configOptions) };
    default:
      return result;
  }
}

function nonblank(value: unknown): value is string {
  return typeof value === 'string' && value.trim().length > 0;
}

function permissionTool(subject: v2.RequestPermissionSubject): Fields | null {
  if (v2.RequestPermissionSubject.isToolCall(subject)) {
    const { toolCall } = subject;
    if (!nonblank(toolCall?.toolCallId)) return null;
    if (toolCall.title != null && typeof toolCall.title !== 'string') return null;
    if (toolCall.kind != null && typeof toolCall.kind !== 'string') return null;
    return fromV2ToolCall(toolCall);
  }
  if (v2.RequestPermissionSubject.isCommand(subject)) {
    const { command, cwd, toolCallId, terminalId } = subject;
    if (!nonblank(command)) return null;
    if (typeof cwd !== 'string' || !path.isAbsolute(cwd)) return null;
    if (toolCallId != null && !nonblank(toolCallId)) return null;
    if (terminalId != null && !nonblank(terminalId)) return null;
    return {
      toolCallId: toolCallId || terminalId || 'command',
      kind: 'execute',
      title: command,
      rawInput: { command, cwd },
    };
  }
  return null;
}

function permission(params: Fields) {
  const { sessionId, title, subject, options, description } = params;
  if (!nonblank(sessionId) || typeof title !== 'string') return null;
  const toolCall = permissionTool(subject as v2.RequestPermissionSubject);
  if (!toolCall || !Array.isArray(options)) return null;
  const ids = new Set<string>();
  for (const option of options) {
    if (
      !approvalOptionSchema.safeParse(option).success ||
      !nonblank(option.optionId) ||
      ids.has(option.optionId)
    ) {
      return null;
    }
    ids.add(option.optionId);
  }
  const meta = objectFields(params._meta);
  return {
    sessionId,
    options,
    toolCall: { ...toolCall, title: toolCall.title ?? title },
    _meta: {
      ...meta,
      sparkPermissionTitle: title,
      ...(typeof description === 'string' && {
        permission: { ...objectFields(meta.permission), description },
      }),
    },
  };
}

function supportedQuestion(params: Fields): boolean {
  const request = params as v2.CreateElicitationRequest;
  return v2.CreateElicitationRequest.isForm(request) || v2.CreateElicitationRequest.isUrl(request);
}

export function fromV2Request(method: string, params: Fields): { method: string; params: Fields } {
  if (method === 'session/request_permission') {
    return {
      method,
      params: permission(params) ?? {
        sessionId: params.sessionId,
        toolCall: { toolCallId: 'unsupported' },
        options: [],
      },
    };
  }
  if (method === 'elicitation/create' && !supportedQuestion(params)) {
    return { method, params: { ...params, mode: '_unsupported' } };
  }
  return { method, params };
}

export function toV2Result(method: string, result: Fields, params: Fields): Fields {
  if (method === 'session/request_permission') {
    const outcome = objectFields(result.outcome);
    if (outcome.outcome !== 'selected') return CANCELLED;
    const request = permission(params);
    return request?.options.some((option) => option.optionId === outcome.optionId)
      ? result
      : CANCELLED;
  }
  if (method === 'elicitation/create') {
    const answer = result as v2.CreateElicitationResponse;
    if (!supportedQuestion(params)) return { action: 'cancel' };
    if (v2.CreateElicitationResponse.isDecline(answer)) return { action: 'decline' };
    if (!v2.CreateElicitationResponse.isAccept(answer)) return { action: 'cancel' };
  }
  return result;
}
