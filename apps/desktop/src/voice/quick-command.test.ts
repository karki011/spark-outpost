import { EventEmitter } from 'node:events';
import { PassThrough } from 'node:stream';
import { expect, it, vi } from 'vitest';
import { pilotCorrection, quickCommand } from '@spark-outpost/contracts';
import { runQuickCommand } from './quick-command.ts';
import { createPilotSearch } from './pilot-search.ts';

it.each([
  ['What’s my volume?', 'volume:read'],
  ['set volume to 0%', 'volume:0'],
  ['set volume to thirty percent', 'volume:30'],
  ['set volume to forty-five percent', 'volume:45'],
  ['Please set the volume to 100 percent.', 'volume:100'],
  ['Turn up the volume', 'volume:up'],
  ['lower my volume', 'volume:down'],
  ['mute my Mac', 'volume:mute'],
  ['unmute speakers', 'volume:unmute'],
  ['pause music', 'music:pause'],
  ['resume Apple Music', 'music:resume'],
  ['next song', 'music:next'],
  ['play the previous track', 'music:previous'],
  ['Close Slack for me.', 'window:close:com.tinyspeck.slackmacgap'],
  ['Can you please close the Zoom window?', 'window:close:us.zoom.xos'],
  ['Close Chrome', 'window:close:com.google.Chrome'],
  ['Close Text Edit', 'window:close:com.apple.TextEdit'],
  ['Close Linear', 'window:close:name:linear'],
  ['close this window', 'window:close'],
  ['Could you please close the focused window?', 'window:close'],
  ['hide this app', 'window:hide'],
  ['zoom the current window', 'window:zoom'],
  ['enter full screen', 'window:fullscreen'],
  ['exit full-screen', 'window:exit-fullscreen'],
  ['move this window to the top', 'window:top'],
  ['move this window to the bottom', 'window:bottom'],
  ['minimize this window', 'window:minimize'],
  ['move this window to the left', 'window:left'],
  ['move the current window right', 'window:right'],
  ['move my window to the other screen', 'window:next'],
  ['center this window', 'window:center'],
])('maps an exact voice request %s to a fixed action', (text, action) => {
  expect(pilotCorrection('Spark, ' + text)).toBe(text);
  expect(quickCommand(text)).toBe(action);
});

it.each([
  'mute',
  'unmute my mic',
  'volume 101%',
  'set volume to -1',
  'volume 3.5%',
  'pause music\nplay music',
  'mute my Mac and open Finder',
  'close Slack and Zoom',
  'close this tab',
  'close my Slack tab',
  'close the other app',
  'do not close Slack',
  'close all windows',
  'do not close this window',
  'close this window and quit',
  'close this window or that tab',
  'close the other window',
  'close this window and discard changes',
  'move all windows left',
  'tell me how to minimize this window',
  'play the second one',
])('rejects %s', (text) => {
  expect(quickCommand(text)).toBeNull();
});

const text = 'volume up';
const wake = { kind: 'wake', text, handsFree: true } as const;
const ready = () => true;

function fixture(receipt = 'Verified') {
  const allowed = vi.fn(async () => true);
  const action = vi.fn();
  const pilot = createPilotSearch(
    allowed,
    undefined,
    undefined,
    undefined,
    undefined,
    async (command, _signal, confirm) => {
      if (!(await confirm())) return null;
      action(command);
      return receipt;
    },
  );
  return { pilot, allowed, action };
}

it('consumes one exact observed wake or explicit Island Pilot request once', async () => {
  const { pilot, action } = fixture();
  const final = { kind: 'final', id: 'island', reason: 'silence', text } as const;
  pilot.observe(final);
  expect((await pilot.run(text, ready)).ok).toBe(false);
  for (const event of [wake, { ...final, text: 'Pilot mode, ' + text }]) {
    pilot.observe(event);
    expect((await pilot.run('volume down', ready)).ok).toBe(false);
    const attempt = pilot.run(text, ready);
    expect((await pilot.run(text, ready)).ok).toBe(false);
    expect(await attempt).toEqual({ ok: true, message: 'Verified' });
  }
  expect(action.mock.calls).toEqual([['volume:up'], ['volume:up']]);
});

it.each([
  'cancel',
  'timeout',
  'conversation',
  'meeting',
  'revoked',
  'locked',
  'disabled',
  'changed',
])('does not operate after %s', async (reason) => {
  vi.useFakeTimers();
  const { pilot, allowed, action } = fixture();
  try {
    pilot.observe(wake);
    if (reason === 'cancel') pilot.observe({ ...wake, text: 'stop' });
    if (reason === 'timeout') vi.advanceTimersByTime(5100);
    if (reason === 'conversation') pilot.observe({ ...wake, conversation: true });
    if (reason === 'meeting') pilot.observe({ ...wake, meetingId: 'meeting' });
    if (reason === 'revoked') allowed.mockResolvedValueOnce(true).mockResolvedValue(false);
    if (reason === 'disabled') allowed.mockResolvedValue(false);
    if (reason === 'changed')
      allowed.mockImplementationOnce(async () => {
        pilot.observe({ ...wake, text: 'volume down' });
        return true;
      });
    expect((await pilot.run(text, () => reason !== 'locked')).ok).toBe(false);
    expect(action).not.toHaveBeenCalled();
  } finally {
    pilot.clear();
    vi.useRealTimers();
  }
});

const spawn = vi.hoisted(() => vi.fn());
vi.mock('node:child_process', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  spawn,
}));
const app = {
  pid: 1,
  bundleId: 'com.apple.TextEdit',
  name: 'TextEdit',
  signature: { valid: true, apple: true },
};

it.each([
  ['window:close:com.apple.TextEdit', app, true, true],
  ['window:close:com.tinyspeck.slackmacgap', app, true, false],
  ['window:close:name:textedit', app, true, true],
  [
    'window:close:com.tinyspeck.slackmacgap',
    {
      ...app,
      bundleId: 'com.tinyspeck.slackmacgap',
      signature: { valid: true, apple: false, teamId: 'fake' },
    },
    true,
    false,
  ],
  [
    'window:close:com.tinyspeck.slackmacgap',
    {
      ...app,
      name: 'Slack',
      bundleId: 'com.tinyspeck.slackmacgap',
      signature: { valid: true, apple: false, teamId: 'BQR82RBBHL' },
    },
    true,
    true,
  ],
  ['window:close', app, true, true],
  ['window:close', app, false, false],
  ['window:close', { ...app, pid: 3 }, true, false],
  ['window:close', { ...app, bundleId: 'com.apple.Passwords' }, true, false],
  ['window:close', { ...app, bundleId: 'com.apple.installer' }, true, false],
  ['window:close', { ...app, bundleId: 'com.apple.Safari' }, true, true],
  ['window:close', { ...app, bundleId: 'com.apple.systempreferences' }, true, true],
  [
    'window:close',
    {
      ...app,
      bundleId: 'com.apple.Safari',
      signature: { apple: false, valid: true, teamId: 'fake' },
    },
    true,
    false,
  ],
  ['window:left', app, true, true],
  ['window:left', app, false, false],
  ['window:left', { ...app, pid: 3 }, true, false],
  ['window:left', { ...app, signature: { valid: false } }, true, false],
  ['window:left', { ...app, bundleId: 'com.apple.systempreferences' }, true, false],
  ['music:pause', app, true, false],
  ['music:pause', { ...app, bundleId: 'com.apple.Music' }, true, true],
  ['volume:up', 'volume', true, true],
  ['volume:up', app, true, false],
])(
  'only confirms %s with an eligible target and fresh permission',
  async (command, target, allowed, success) => {
    const stdin = new PassThrough();
    const stdout = new PassThrough();
    const written: string[] = [];
    const kill = vi.fn();
    spawn.mockReturnValueOnce(Object.assign(new EventEmitter(), { stdin, stdout, kill }));
    stdin.on('data', (data: Buffer) => {
      const line = data.toString().trim();
      written.push(line);
      stdout.write(
        (line === 'confirm'
          ? 'Done'
          : typeof target === 'string'
            ? target
            : JSON.stringify(target)) + '\n',
      );
    });
    const result = await runQuickCommand(
      '/helper',
      () => new Set([3]),
      command,
      new AbortController().signal,
      async () => allowed,
    );
    const native = command.startsWith('window:close:') ? 'window:close' : command;
    expect(written).toEqual(success ? [native, 'confirm'] : [native]);
    const mismatch = command === 'window:close:com.tinyspeck.slackmacgap' && target === app;
    expect(result).toBe(mismatch ? 'window:mismatch' : success ? 'Done' : null);
    expect(kill).toHaveBeenCalledOnce();
  },
);

it('allows a replacement command during confirmation and preserves it through a yes', async () => {
  const { pilot, action } = fixture();
  const text = 'Export demo color equals blue';
  const event = { kind: 'final', text, id: 'confirm', reason: 'silence' } as const;
  pilot.observe(event, true);
  pilot.observe({ ...event, text: 'yes' }, true);
  await pilot.run(text, ready);
  expect(action.mock.calls).toEqual([['export:DEMO_COLOR=blue']]);
});

it('binds a direct launch to one exact utterance and rechecks access at dispatch', async () => {
  const { pilot, allowed, action } = fixture();
  const text = 'Open Calculator';
  pilot.observe({ ...wake, text, verifiedAddressed: true });
  await pilot.run('Open Terminal', ready);
  await pilot.run(text, ready);
  await pilot.run(text, ready);
  expect(action.mock.calls).toEqual([['open:com.apple.calculator']]);
  pilot.observe({ ...wake, text, verifiedAddressed: true });
  allowed.mockResolvedValueOnce(true).mockResolvedValueOnce(false);
  await pilot.run(text, ready);
  expect(action).toHaveBeenCalledTimes(1);
});

it('keeps a slow Terminal launch unconfirmed without replaying the export', async () => {
  const { pilot, action } = fixture('export:pending');
  const text = 'Export demo color equals blue';
  pilot.observe({ ...wake, text, verifiedAddressed: true });
  expect(await pilot.run(text, ready)).toMatchObject({
    ok: false,
    message: expect.stringContaining('still be starting'),
  });
  await pilot.run(text, ready);
  expect(action).toHaveBeenCalledOnce();
});

it('restricts simple exports to addressed Voice ID or deliberate dictation', async () => {
  const { pilot, action } = fixture();
  const text = 'Open Terminal and export demo color equals blue.';
  for (const event of [
    { ...wake, text },
    { ...wake, text, verifiedAddressed: true, conversation: true },
    { ...wake, text, verifiedAddressed: true, meetingId: 'meeting' },
  ] as const) {
    pilot.observe(event);
    await pilot.run(text, ready);
  }
  expect(action).not.toHaveBeenCalled();
  pilot.observe({ ...wake, text, verifiedAddressed: true });
  await pilot.run(text, ready);
  expect(action.mock.calls).toEqual([['export:DEMO_COLOR=blue']]);
});

it('binds a named close to the verified utterance and consumes it once', async () => {
  const { pilot, action } = fixture();
  pilot.observe({ ...wake, text: 'Close Slack', verifiedAddressed: true });
  await pilot.run('Close Zoom', ready);
  await pilot.run('Close this window', ready);
  await pilot.run('Close Slack', ready);
  await pilot.run('Close Slack', ready);
  expect(action.mock.calls).toEqual([['window:close:com.tinyspeck.slackmacgap']]);
});
it.each(['Open browser', 'Open my default browser', 'Can you bring up the web browser for me?'])(
  'launches the Mac default browser for %s',
  async (text) => {
    const { pilot, action } = fixture();
    pilot.observe({ ...wake, text, directOpen: true });
    await pilot.run(text, ready);
    expect(action.mock.calls).toEqual([['open:default-browser']]);
  },
);
it('closes once per spoken command and never from a meeting or conversation', async () => {
  const { pilot, action } = fixture();
  const text = 'Close this window.';
  for (const event of [
    { ...wake, text, meetingId: 'm' },
    { ...wake, text, conversation: true },
  ] as const) {
    pilot.observe(event);
    await pilot.run(text, ready);
  }
  expect(action).not.toHaveBeenCalled();
  for (const event of [
    { ...wake, text, verifiedAddressed: true },
    { kind: 'final', id: 'island', reason: 'silence', text },
  ] as const) {
    pilot.observe(event);
    await pilot.run('close this tab', ready);
    await pilot.run(text, ready);
    await pilot.run(text, ready);
  }
  expect(action.mock.calls).toEqual([['window:close'], ['window:close']]);
});

it('does not report success or retry if closing leaves a native prompt', async () => {
  const execute = vi.fn(async () => 'window:unconfirmed');
  const pilot = createPilotSearch(
    async () => true,
    undefined,
    undefined,
    undefined,
    undefined,
    execute,
  );
  const text = 'close this window';
  pilot.observe({ ...wake, text, verifiedAddressed: true });
  expect(await pilot.run(text, ready)).toMatchObject({
    ok: false,
    message: expect.stringContaining('prompt'),
  });
  await pilot.run(text, ready);
  expect(execute).toHaveBeenCalledOnce();
  pilot.clear();
});
it.each(['Open Calculator', 'Close this window', 'Close Slack'])(
  'ignores unverified wake for %s',
  async (text) => {
    const { pilot, action } = fixture();
    pilot.observe({ ...wake, text });
    await pilot.run(text, ready);
    expect(action).not.toHaveBeenCalled();
  },
);

it('starts the Terminal verification deadline after confirmation and reports timeout as pending', async () => {
  vi.useFakeTimers();
  try {
    const stdin = new PassThrough();
    const stdout = new PassThrough();
    const kill = vi.fn();
    spawn.mockReturnValueOnce(Object.assign(new EventEmitter(), { stdin, stdout, kill }));
    const command = 'export:DEMO_COLOR=blue';
    stdin.once('data', () => stdout.write(command + '\n'));
    const result = runQuickCommand(
      '/helper',
      () => new Set(),
      command,
      new AbortController().signal,
      async () => {
        await new Promise((resolve) => setTimeout(resolve, 12000));
        return true;
      },
    );
    await vi.advanceTimersByTimeAsync(40000);
    expect(kill).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(8000);
    expect(await result).toBe('export:pending');
    expect(kill).toHaveBeenCalledOnce();
  } finally {
    vi.useRealTimers();
  }
});

it('opens Zoom once for an addressed launch but never from a follow-up', async () => {
  const { pilot, action } = fixture();
  const text = 'Open Zoom for me.';
  pilot.observe({ ...wake, text });
  await pilot.run('Open Zoom', ready);
  expect(action).not.toHaveBeenCalled();
  for (const other of [
    'Export demo color equals blue',
    'Close this window',
    'Open Zoom and read the title',
  ]) {
    pilot.observe({ ...wake, text: other, directOpen: true });
    await pilot.run(other, ready);
  }
  pilot.observe({ ...wake, text, directOpen: true });
  await pilot.run('Open Zoom', ready);
  await pilot.run('Open Zoom', ready);
  expect(action.mock.calls).toEqual([['open:us.zoom.xos']]);
});

it('binds an inferred launch to its original transcript and consumes it only once', async () => {
  const { pilot, action } = fixture();
  const text = 'Get me online';
  pilot.observe({ ...wake, text, suggestion: 'browser' });
  expect(action).not.toHaveBeenCalled();
  expect((await pilot.run('Open Slack', ready)).ok).toBe(false);
  expect((await pilot.run(text, ready)).ok).toBe(true);
  expect((await pilot.run(text, ready)).ok).toBe(false);
  expect(action.mock.calls).toEqual([['open:default-browser']]);
  pilot.clear();
});

it('drops inferred launches on cancellation, conversation, permission failure and timeout', async () => {
  vi.useFakeTimers();
  try {
    const { pilot, action, allowed } = fixture();
    const event = { ...wake, text: 'Bring up my work messages', suggestion: 'slack' as const };
    pilot.observe(event);
    pilot.observe({ kind: 'wakeStop' });
    await pilot.run(event.text, ready);
    pilot.observe({ ...event, conversation: true });
    await pilot.run(event.text, ready);
    pilot.observe(event);
    await vi.advanceTimersByTimeAsync(31000);
    await pilot.run(event.text, ready);
    pilot.observe(event);
    allowed.mockResolvedValue(false);
    await pilot.run(event.text, ready);
    expect(action).not.toHaveBeenCalled();
    pilot.clear();
  } finally {
    vi.useRealTimers();
  }
});
