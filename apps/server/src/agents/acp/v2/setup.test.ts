import path from 'node:path';
import { displayTitle } from '../../../workflow/approval-payload.ts';
import type * as acp from '@agentclientprotocol/sdk/unstable';
import { describe, expect, it } from 'vitest';
import { CLIENT_INFO, turnCapabilities } from '../client-info.ts';
import { supportsTransport } from '../repo-session.ts';
import { choices } from '../session-config.ts';
import { listsSessions, resumeMethod, supportsClose } from '../session-open.ts';
import { steeringSupported } from '../steering.ts';
import { approvalRequestFrom } from '../permission-request.ts';
import { fromV2Request, fromV2Result, toV2Request, toV2Result } from './setup.ts';

describe('ACP v2 setup', () => {
  it('offers supported client features and retains the v1 fields for older peers', () => {
    const clientCapabilities = turnCapabilities(true, true);
    const request = { protocolVersion: 1, clientInfo: CLIENT_INFO, clientCapabilities };
    const { params } = toV2Request('initialize', request);
    expect(params).toMatchObject({
      protocolVersion: 2,
      info: CLIENT_INFO,
      capabilities: { elicitation: { form: {}, url: {} }, _meta: clientCapabilities._meta },
      clientCapabilities,
    });
    expect(params.capabilities).not.toHaveProperty('fs');
    expect(request.protocolVersion).toBe(1);
  });

  it('exposes mandatory session operations and honors optional v2 MCP transports', () => {
    const result = fromV2Result(
      'initialize',
      {
        protocolVersion: 2,
        info: { name: 'agent', version: '2' },
        capabilities: {
          auth: { status: {} },
          loadSession: true,
          session: { prompt: { image: {} }, mcp: { http: {} }, additionalDirectories: {} },
        },
        _meta: { vendor: true },
      },
      {},
    ) as acp.InitializeResponse;
    expect(result).toMatchObject({
      protocolVersion: 1,
      agentInfo: { name: 'agent' },
      _meta: { vendor: true },
      agentCapabilities: {
        auth: { status: {} },
        promptCapabilities: { image: true, audio: false },
        sessionCapabilities: { additionalDirectories: {} },
      },
    });
    expect(result.agentCapabilities).not.toHaveProperty('loadSession');
    expect(resumeMethod(result)).toBe('resume');
    expect(listsSessions(result)).toBe(true);
    expect(supportsClose(result)).toBe(true);
    expect(steeringSupported(result)).toBe(true);
    expect(supportsTransport(result, 'stdio')).toBe(false);
    expect(supportsTransport(result, 'http')).toBe(true);
    expect(supportsTransport(result, 'sse')).toBe(false);
    expect(supportsTransport({ protocolVersion: 1 }, 'stdio')).toBe(true);
  });

  it('maps auth method ids and terminal environments while ignoring future variants', () => {
    const authMethods = [
      { type: 'agent', methodId: 'web', name: 'Web' },
      { type: 'terminal', methodId: 'cli', name: 'CLI', env: [{ name: 'TEST', value: '1' }] },
      { type: 'other', methodId: 'future', name: 'Future' },
    ];
    expect(fromV2Result('initialize', { authMethods }, {}).authMethods).toEqual([
      { id: 'web', name: 'Web' },
      { type: 'terminal', id: 'cli', name: 'CLI', env: { TEST: '1' } },
    ]);
    expect(toV2Request('authenticate', { methodId: 'web' })).toEqual({
      method: 'auth/login',
      params: { methodId: 'web' },
    });
    expect(toV2Request('logout', {}).method).toBe('auth/logout');
    expect(toV2Request('auth/status', {}).method).toBe('auth/status');
  });

  it('retains session options, environment and system prompt, requesting replay only on load', () => {
    const request = {
      cwd: '/repo',
      additionalDirectories: ['/lib'],
      _meta: { vendor: {} },
      mcpServers: [
        { name: 'tools', command: '/bin/tools', env: [] },
        { type: 'http', name: 'remote', url: 'https://example.org' },
      ],
      systemPrompt: { mode: 'append', content: [{ type: 'text', text: 'instructions' }] },
      configOptions: [{ configId: 'mode', value: 'ask' }],
    };
    const fresh = toV2Request('session/new', request);
    expect(fresh.params).toEqual({
      ...request,
      mcpServers: [{ ...request.mcpServers[0], type: 'stdio' }, request.mcpServers[1]],
      configOptions: [{ type: 'id', configId: 'mode', value: 'ask' }],
    });
    const resumed = toV2Request('session/resume', { ...request, sessionId: 's' });
    expect(resumed.params).toEqual({ ...fresh.params, sessionId: 's' });
    expect(toV2Request('session/load', { ...request, sessionId: 's' })).toEqual({
      method: 'session/resume',
      params: { ...resumed.params, replayFrom: { type: 'start' } },
    });
  });

  it('resolves a bare stdio executable using only the launch PATH', () => {
    const request = {
      cwd: process.cwd(),
      mcpServers: [{ name: 'tools', command: path.basename(process.execPath) }],
    };
    const env = { PATH: path.dirname(process.execPath) };
    expect(toV2Request('session/new', request, env).params.mcpServers).toEqual([
      { name: 'tools', type: 'stdio', command: process.execPath },
    ]);
    expect(() => toV2Request('session/load', request, { PATH: '' })).toThrow('MCP server "tools"');
  });

  it('keeps grouped choices and booleans usable across setting changes', () => {
    const configOptions = [
      {
        type: 'select',
        configId: 'model',
        name: 'Model',
        currentValue: 'm',
        options: [{ groupId: 'g', name: 'Models', options: [{ name: 'Model M', value: 'm' }] }],
      },
      { type: 'boolean', configId: 'fast', name: 'Fast', currentValue: false },
      { type: 'future', configId: 'future', name: 'Future' },
    ];
    const method = 'session/set_config_option';
    const result = fromV2Result(
      method,
      { configOptions },
      {},
    ) as acp.SetSessionConfigOptionResponse;
    expect(result.configOptions.map(({ id }) => id)).toEqual(['model', 'fast']);
    expect(choices(result.configOptions[0]!)).toMatchObject([{ value: 'm', group: 'Models' }]);
    expect(toV2Request(method, { configId: 'model', value: 'm' }).params.type).toBe('id');
    expect(toV2Request(method, { configId: 'fast', value: false }).params.type).toBe('boolean');
  });
});

describe('ACP v2 client requests', () => {
  const method = 'session/request_permission';
  const allow = { optionId: 'yes', name: 'Allow', kind: 'allow_once' };
  const command = { type: 'command', command: 'echo hi', cwd: '/repo' };
  const request = {
    sessionId: 's',
    title: 'Run',
    description: 'Verify',
    subject: command,
    options: [allow],
  };
  const selected = { outcome: { outcome: 'selected', optionId: 'yes' } };
  const cancelled = { outcome: { outcome: 'cancelled' } };

  it('routes command subjects through the existing approval gate with their actual cwd', () => {
    const params = fromV2Request(method, request).params as acp.RequestPermissionRequest;
    expect(
      approvalRequestFrom(params, { cwd: '/other', roots: [], home: '/home', rpcId: 'r' }),
    ).toMatchObject({
      kind: 'execute',
      command: 'echo hi',
      cwd: '/repo',
      agentReason: 'Verify',
    });
    expect(toV2Result(method, selected, request)).toEqual(selected);
  });

  it('displays the request title separately from the underlying action', () => {
    const params = fromV2Request(method, {
      ...request,
      title: 'Allow changes?',
      subject: { type: 'tool_call', toolCall: { toolCallId: 'edit', kind: 'edit', title: 'Edit' } },
    }).params as acp.RequestPermissionRequest;
    const gate = approvalRequestFrom(params, {
      cwd: '/repo',
      roots: [],
      home: '/home',
      rpcId: 'r',
    });
    expect(gate.title).toBe('Edit');
    expect(displayTitle(gate)).toBe('Allow changes?');
  });

  it('preserves the nested tool call, ignoring any competing top-level tool call', () => {
    const toolCall = { toolCallId: 'id', kind: 'read', rawInput: { path: '/repo/file' } };
    const params = fromV2Request(method, {
      ...request,
      subject: { type: 'tool_call', toolCall },
      toolCall: { kind: 'other' },
    }).params;
    expect(params.toolCall).toEqual({ ...toolCall, title: 'Run' });
  });

  it('never selects an unoffered id, an ambiguous choice or an unsupported subject', () => {
    for (const change of [
      { subject: null },
      { subject: { type: 'tool_call' } },
      { subject: { type: 'tool_call', toolCall: {} } },
      { subject: { type: 'tool_call', toolCall: { toolCallId: 1 } } },
      { subject: { ...command, command: null } },
      { subject: { ...command, command: 1 } },
      { subject: { ...command, cwd: undefined } },
      { subject: { ...command, cwd: 1 } },
      { subject: { ...command, toolCallId: 1 } },
      { subject: { ...command, terminalId: ' ' } },
      { options: [allow, { ...allow, optionId: ' ' }] },
      { options: [allow, null] },
      { subject: { type: 'tool_call', toolCall: { toolCallId: 'id', kind: 4 } } },
      { subject: { type: 'future' } },
      { subject: { ...command, cwd: 'relative' } },
      { options: [allow, { ...allow, kind: 'reject_once' }] },
      { options: [{ ...allow, kind: 'unknown' }] },
    ]) {
      const invalid = { ...request, ...change };
      expect(fromV2Request(method, invalid).params.options).toEqual([]);
      expect(toV2Result(method, selected, invalid)).toEqual(cancelled);
    }
    expect(toV2Result(method, selected, { ...request, options: [] })).toEqual(cancelled);
  });

  it('keeps form and URL scopes and fails closed on unknown questions or answers', () => {
    const ask = 'elicitation/create';
    const form = {
      mode: 'form',
      requestId: 4,
      message: 'Answer',
      requestedSchema: { type: 'object', properties: {} },
    };
    const url = {
      mode: 'url',
      sessionId: 's',
      message: 'Open',
      elicitationId: 'id',
      url: 'https://example.org',
    };
    for (const params of [form, url]) {
      expect(fromV2Request(ask, params).params).toEqual(params);
      expect(toV2Result(ask, { action: 'accept' }, params)).toEqual({ action: 'accept' });
      expect(toV2Result(ask, { action: 'unknown' }, params)).toEqual({ action: 'cancel' });
    }
    expect(toV2Result(ask, { action: 'accept' }, { ...form, mode: 'unknown' })).toEqual({
      action: 'cancel',
    });
  });
});
