import { describe, expect, it, vi } from 'vitest';
import { JEV_TUNED_MODEL } from '../advisor/jev.ts';
import type { Db } from '../persistence/db.ts';
import { memorySecretStore } from '../setup/secrets.ts';
import { pilotBundleId, routePilot, validatedPilotRoute } from './pilot-routing.ts';

const signal = new AbortController().signal;
const other = { source: 'local', intent: 'other' };
const open = { source: 'local', intent: 'open_app', app: 'Calculator' };
const natural = 'Bring Calculator to the front';
const explicit = 'Open Calculator';
const quickTime =
  'in quick time player read the file name, elapsed time, and duration, do not play it.';

function response(choice = 'open_app', confidence = 1) {
  return Response.json({
    model: JEV_TUNED_MODEL,
    answers: {
      intent: { type: 'choice', choice, confidence, probabilities: { [choice]: confidence } },
    },
  });
}

function fixture() {
  const query = vi.fn(async () => ({ rows: [{ model: null }] }));
  const fetch = vi.fn<typeof globalThis.fetch>(async () => response());
  const deps = {
    workspaceId: 'local',
    db: { query } as unknown as Db,
    secrets: memorySecretStore({ jev: 'test-key' }),
    baseUrl: 'https://typesafe.test',
    fetch,
  };
  return { deps, query, fetch };
}

describe('Pilot app routing before the turn', () => {
  it.each([
    ['Open X Code', 'open_app', 'Xcode', 'com.apple.dt.Xcode'],
    ['Read the selected row in Numbers', 'read_app', 'Numbers', 'com.apple.iWork.Numbers'],
    ['Open Dictionary', 'open_app', 'Dictionary', 'com.apple.Dictionary'],
    [
      'Read the window title in Activity Monitor',
      'read_app',
      'Activity Monitor',
      'com.apple.ActivityMonitor',
    ],
    ['Read the selected item in Finder', 'read_app', 'Finder', 'com.apple.finder'],
    ['Open Font Book', 'open_app', 'Font Book', 'com.apple.FontBook'],
    ['Read the selected tab in Maps', 'read_app', 'Maps', 'com.apple.Maps'],
  ])('routes %s locally and binds it to the requested app', async (request, intent, app, id) => {
    const { deps, fetch } = fixture();
    const route = await routePilot(deps, request, signal);
    expect(route).toEqual({
      intent,
      app,
      source: 'local',
      ...(request.includes('window title') ? { titles: [app] } : {}),
    });
    expect(fetch).not.toHaveBeenCalled();
    expect(pilotBundleId(app)).toBe(id);
    expect(validatedPilotRoute(request, route)).toEqual(route);
    expect(validatedPilotRoute(request, { ...route, app: 'Music' })).toBeUndefined();
  });

  it('binds local title steps to their original apps and order', async () => {
    const text = 'Read the window titles in Finder and Text Edit then Notes.';
    const route = await routePilot(null, text, signal);
    expect(route).toEqual({
      intent: 'read_app',
      app: 'Finder',
      titles: ['Finder', 'TextEdit', 'Notes'],
      source: 'local',
    });
    expect(validatedPilotRoute(text, { ...route, titles: ['Notes'] })).toBeUndefined();
    expect(validatedPilotRoute(text, { ...route, source: 'jev' })).toBeUndefined();
    for (const suffix of [
      'Finder and Finder',
      'Notes and Safari',
      'Notes and send email',
      'Maps and Clock and Music and Zoom',
    ]) {
      expect(await routePilot(null, 'Read window titles in ' + suffix, signal)).toEqual(other);
    }
  });

  it('only sends a constrained app-neutral request and keeps the actual target local', async () => {
    const { deps, query, fetch } = fixture();
    expect(await routePilot(null, natural, signal)).toEqual(other);
    expect(await routePilot(deps, natural, signal)).toEqual({ ...open, source: 'jev' });
    expect(query).toHaveBeenCalledWith(expect.stringContaining('disconnected_at IS NULL'), [
      'local',
    ]);
    expect(fetch).toHaveBeenCalledOnce();
    const [url, init] = fetch.mock.calls[0]!;
    expect(url).toBe('https://typesafe.test/v1/systemone');
    const body = String(init?.body);
    expect(JSON.parse(body).state).toEqual({ request: 'bring ExampleApp to the front' });
    expect(body).not.toMatch(/calculator|test-key/i);
    expect(pilotBundleId('Calculator')).toBe('com.apple.calculator');
    expect(pilotBundleId('Safari')).toBeNull();
    expect(pilotBundleId('com.apple.calculator')).toBeNull();
  });

  it.each([
    [quickTime, 'QuickTime Player'],
    ['Read the current expression and result in Calculator, do not change anything.', 'Calculator'],
    ['Read the title in Text Edit.', 'TextEdit'],
  ])('allows the single read in %s', async (request, app) => {
    const { deps, query, fetch } = fixture();
    expect(await routePilot(deps, request, signal)).toEqual({
      source: 'local',
      intent: 'read_app',
      app,
    });
    expect(query).not.toHaveBeenCalled();
    expect(fetch).not.toHaveBeenCalled();
    expect(await routePilot(null, request, signal)).toEqual({
      source: 'local',
      intent: 'read_app',
      app,
    });
  });

  it.each([
    ['Could you pull up Notes for me?', 'open_app', 'Notes'],
    ['Could you get Calculator ready for me?', 'open_app', 'Calculator'],
    ['Can you tell me what is visible in Calculator?', 'read_app', 'Calculator'],
    ['I’d like to open Zoom.', 'open_app', 'Zoom'],
    ['What’s the duration shown in QuickTime Player?', 'read_app', 'QuickTime Player'],
    ['What number is showing in Calculator?', 'read_app', 'Calculator'],
    ['Tell me what the Clock app shows.', 'read_app', 'Clock'],
  ])('checks natural phrasing with Jev before specializing %s', async (text, intent, app) => {
    const { deps, fetch } = fixture();
    fetch.mockResolvedValueOnce(response(intent));
    expect(await routePilot(deps, text, signal)).toEqual({ source: 'jev', intent, app });
    expect(await routePilot(null, text, signal)).toEqual(other);
  });

  it('binds new wording to the named target and never turns a read into an open', async () => {
    const { deps, fetch } = fixture();
    const text = 'Could you get Calculator ready for me?';
    const route = await routePilot(deps, text, signal);
    expect(validatedPilotRoute(text, route)).toEqual({ ...open, source: 'jev' });
    expect(validatedPilotRoute(text, { ...route, app: 'Notes' })).toBeUndefined();
    expect(JSON.parse(String(fetch.mock.calls[0]![1]?.body)).state.request).toBe(
      'could you get ExampleApp ready for me?',
    );
    const read = 'Can you tell me what is visible in Calculator?';
    expect(validatedPilotRoute(read, route)).toBeUndefined();
    expect(await routePilot(deps, read, signal)).toEqual({ source: 'jev', intent: 'other' });
  });

  it('keeps ineligible speech out of the advisor entirely', async () => {
    const { deps, query, fetch } = fixture();
    for (const text of [
      'Stop',
      'Cancel that',
      'Stop the music in Music',
      'Don’t open Slack',
      'He said open Zoom',
      'Write the words open Slack',
      'How do I launch Calculator?',
      'If I said open Mail what would you do',
      'Open Slack and message Alex',
      'Open Notes then read the first line',
      'Open Notes or Calculator',
      'Open it',
      'Read the password in Notes',
      'Open Safari',
      'Open System Settings',
      'Launch ExampleApp',
      'Read the result in Calculator. Now open Notes.',
      'Open "Notes"',
      'Open Notes\n',
      'Open Calculator\u202e',
      'Send that to Alex',
      'Actually make it tomorrow',
      'Open ' + ' '.repeat(200) + 'Finder',
    ]) {
      expect(await routePilot(deps, text, signal), text).toEqual(other);
    }
    expect(query).not.toHaveBeenCalled();
    expect(fetch).not.toHaveBeenCalled();
  });

  it('skips even the connection lookup on explicit app opens', async () => {
    const { deps, query, fetch } = fixture();
    expect(await routePilot(deps, explicit, signal)).toEqual(open);
    expect(query).not.toHaveBeenCalled();
    expect(fetch).not.toHaveBeenCalled();
  });

  it('falls back to strict local requests without a connection or credentials', async () => {
    const { deps, query, fetch } = fixture();
    query.mockResolvedValueOnce({ rows: [] });
    expect(await routePilot(deps, natural, signal)).toEqual(other);
    await deps.secrets.delete('jev');
    expect(await routePilot(deps, explicit, signal)).toEqual(open);
    expect(await routePilot(deps, natural, signal)).toEqual(other);
    expect(fetch).not.toHaveBeenCalled();
  });

  it('refuses a shortcut on disagreement, uncertainty or an unknown choice', async () => {
    const { deps, fetch } = fixture();
    for (const reply of [
      response('read_app'),
      response('other'),
      response('open_app', 0.89),
      response('allow'),
    ]) {
      fetch.mockResolvedValueOnce(reply);
      expect(await routePilot(deps, natural, signal)).toEqual({ source: 'jev', intent: 'other' });
    }
  });

  it('limits delays including connection lookup and never sends a late request', async () => {
    const { deps, query, fetch } = fixture();
    let resolve!: () => void;
    const pending = new Promise<{ rows: { model: null }[] }>((done) => {
      resolve = () => done({ rows: [{ model: null }] });
    });
    query.mockReturnValueOnce(pending);
    expect(await routePilot({ ...deps, timeoutMs: 10 }, natural, signal)).toEqual(other);
    resolve();
    await pending;
    expect(fetch).not.toHaveBeenCalled();
  });

  it('falls back on transport failure, bad responses and timeouts', async () => {
    const { deps, fetch } = fixture();
    fetch.mockRejectedValueOnce(new Error('offline')).mockResolvedValueOnce(Response.json({}));
    expect(await routePilot(deps, natural, signal)).toEqual(other);
    expect(await routePilot(deps, natural, signal)).toEqual(other);
    fetch.mockImplementationOnce(
      async (_, init) =>
        new Promise((_, reject) => {
          init?.signal?.addEventListener('abort', () => reject(new Error('aborted')));
        }),
    );
    expect(await routePilot({ ...deps, timeoutMs: 10 }, natural, signal)).toEqual(other);
    expect(fetch.mock.calls.at(-1)?.[1]?.signal?.aborted).toBe(true);
  });

  it('propagates a stop instead of treating it as a local fallback', async () => {
    const { deps, fetch } = fixture();
    const controller = new AbortController();
    fetch.mockImplementationOnce(async () => {
      controller.abort();
      return response();
    });
    await expect(routePilot(deps, natural, controller.signal)).rejects.toMatchObject({
      name: 'AbortError',
    });
    await expect(routePilot(deps, natural, controller.signal)).rejects.toMatchObject({
      name: 'AbortError',
    });
    expect(fetch).toHaveBeenCalledOnce();
  });

  it('revalidates persisted targets and route provenance against the request', () => {
    expect(validatedPilotRoute(explicit, open)).toEqual(open);
    expect(validatedPilotRoute(natural, { ...open, source: 'jev' })).toEqual({
      ...open,
      source: 'jev',
    });
    expect(validatedPilotRoute(explicit, other)).toEqual(other);
    expect(validatedPilotRoute(explicit, undefined)).toBeUndefined();
    expect(validatedPilotRoute(explicit, { ...open, source: 'unknown' })).toBeUndefined();
    expect(validatedPilotRoute(natural, open)).toEqual(open);
    expect(validatedPilotRoute('Read the result in Calculator', open)).toBeUndefined();
    expect(validatedPilotRoute('Open Finder', open)).toBeUndefined();
    expect(validatedPilotRoute('Open Calculator and press seven', open)).toBeUndefined();
  });
});
