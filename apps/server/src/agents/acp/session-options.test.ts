import type * as acp from '@agentclientprotocol/sdk/unstable';
import { describe, expect, it, vi } from 'vitest';
import {
  advertisesSessionOptions,
  parseSessionOptions,
  readSessionOptions,
} from './session-options.ts';

const init = (sessionCapabilities: object): acp.InitializeResponse =>
  ({ protocolVersion: 1, agentCapabilities: { sessionCapabilities } }) as acp.InitializeResponse;

const model = {
  id: 'model',
  name: 'Model',
  category: 'model',
  type: 'select',
  currentValue: 'fast-1',
  options: [{ value: 'fast-1', name: 'Fast One', _meta: { kind: 'standard' } }],
};
const grouped = {
  id: 'mode',
  name: 'Mode',
  type: 'select',
  currentValue: 'agent',
  options: [{ group: 'modes', name: 'Modes', options: [{ value: 'agent', name: 'Agent' }] }],
};
const toggle = { id: 'fast', name: 'Fast mode', type: 'boolean', currentValue: false };

describe('whether an agent offers session/options', () => {
  it('is offered only when initialize advertises the capability', () => {
    expect(advertisesSessionOptions(init({ options: {} }))).toBe(true);
    expect(advertisesSessionOptions(init({ options: null }))).toBe(false);
    expect(advertisesSessionOptions(init({}))).toBe(false);
    expect(advertisesSessionOptions({ protocolVersion: 1 })).toBe(false);
  });
});

describe('a session/options response', () => {
  it('is kept as sent when every option is well formed', () => {
    const response = { configOptions: [model, grouped, toggle], modes: null, extra: 1 };
    expect(parseSessionOptions(response)).toBe(response);
    expect(parseSessionOptions({})).toEqual({});
  });

  it.each([
    ['is not an object', 'options'],
    ['is missing', null],
    ['lists options that are not a list', { configOptions: { model } }],
    ['has an option without a type', { configOptions: [{ ...model, type: undefined }] }],
    ['has an option of an unknown type', { configOptions: [{ ...model, type: 'slider' }] }],
    ['has a select without choices', { configOptions: [{ ...model, options: undefined }] }],
    ['has a choice without a value', { configOptions: [{ ...model, options: [{ name: 'x' }] }] }],
    ['has a select whose value is not text', { configOptions: [{ ...model, currentValue: 3 }] }],
    ['has a toggle whose value is text', { configOptions: [{ ...toggle, currentValue: 'on' }] }],
    ['has an option without an id', { configOptions: [{ ...model, id: '' }] }],
  ])('is refused when it %s', (_name, response) => {
    expect(parseSessionOptions(response)).toBeNull();
  });
});

describe('reading session/options', () => {
  const session = { cwd: '/camp', _meta: { claudeCode: { options: {} } } };

  it('asks with the folder and meta of the session it stands for, and no session id', async () => {
    const request = vi.fn(async () => ({ configOptions: [model] }));
    const offered = await readSessionOptions({ request } as never, init({ options: {} }), session);
    expect(offered).toEqual({ configOptions: [model] });
    expect(request.mock.calls).toEqual([['session/options', session]]);
  });

  it('leaves out an empty meta', async () => {
    const request = vi.fn(async () => ({}));
    await readSessionOptions({ request } as never, init({ options: {} }), {
      cwd: '/camp',
      _meta: null,
    });
    expect(request.mock.calls).toEqual([['session/options', { cwd: '/camp' }]]);
  });

  it('never asks an agent that does not advertise it', async () => {
    const request = vi.fn();
    expect(await readSessionOptions({ request } as never, init({}), session)).toBeNull();
    expect(request).not.toHaveBeenCalled();
  });

  it('reads nothing when the agent refuses or answers with something else', async () => {
    const refused = vi.fn(async () => Promise.reject(new Error('Method not found')));
    const options = init({ options: {} });
    expect(await readSessionOptions({ request: refused } as never, options, session)).toBeNull();
    const garbled = vi.fn(async () => ({ configOptions: 'none' }));
    expect(await readSessionOptions({ request: garbled } as never, options, session)).toBeNull();
  });

  it('stops waiting for an agent that never answers', async () => {
    const silent = vi.fn(() => new Promise(() => undefined));
    const started = Date.now();
    const offered = await readSessionOptions(
      { request: silent } as never,
      init({ options: {} }),
      session,
      50,
    );
    expect(offered).toBeNull();
    expect(Date.now() - started).toBeLessThan(2_000);
  });
});
