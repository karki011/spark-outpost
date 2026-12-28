import { expect, it } from 'vitest';
import {
  recordLaunch,
  repeatLaunch,
  continuePilot,
  rememberPilot,
  followUpTranscript,
} from './pilot-context.ts';

it('restates a follow-up as a fresh read and never repeats an action', () => {
  const recent = rememberPilot('Read the selected item in Finder.', 100);
  expect(continuePilot('What’s its window title?', recent, 200)).toBe(
    'Read the window title in Finder',
  );
  expect(continuePilot('Read the selection there', recent, 90100)).toBe('Read the selection there');
  for (const text of [
    'Send it',
    'Read the selection and send it',
    'Read the selection in Notes',
    'Click there',
  ])
    expect(continuePilot(text, recent, 210)).toBe(text);
  expect(rememberPilot('Open random things', 100)).toBeNull();
  expect(rememberPilot('Open Notes and Clock', 100)).toBeNull();
});

it('turns a short addressed follow-up into a new draft and drops context on a topic change', () => {
  const recent = { current: rememberPilot('Open Finder', Date.now()) };
  expect(
    followUpTranscript('What’s selected there?', 'What’s selected there?', recent, false),
  ).toBe('Pilot mode, Read the selected item in Finder');
  expect(followUpTranscript('What time is it?', 'What time is it?', recent, false)).toBe(
    'What time is it?',
  );
  expect(recent.current).toBeNull();
});

it.each([
  'What’s the window title in Finder?',
  'Read window titles in Finder',
  'Tell me the current window title of Finder.',
])('remembers the single title target in %s', (text) => {
  const recent = { current: rememberPilot(text, Date.now()) };
  expect(followUpTranscript('yes', 'yes', recent, true)).toBe('yes');
  expect(followUpTranscript('What’s selected there?', 'What’s selected there?', recent, true)).toBe(
    'Pilot mode, Read the selected item in Finder',
  );
  expect(rememberPilot('Read window titles in Finder and Pages', 100)).toBeNull();
});

it('routes app references for review without inventing an open command', () => {
  const recent = { current: rememberPilot('Bring Clock to the front.', Date.now()) };
  expect(recent.current?.app).toBe('Clock');
  for (const text of [
    'Could you bring it back to the front for me?',
    'Please show me that same app again.',
  ]) {
    expect(followUpTranscript(text, text, recent, false)).toBe('Pilot mode, ' + text);
  }
  const expired = { current: rememberPilot('Open Clock', 0) };
  expect(followUpTranscript('Open it', 'Open it', expired, false)).toBe('Open it');
  expect(followUpTranscript('Send it', 'Send it', recent, false)).toBe('Send it');
});

it('repeats only confirmed launches in the current time window', () => {
  const first = recordLaunch(null, 'Calculator', 100);
  const clock = recordLaunch(first, 'Clock', 200);
  const again = 'Please show me that same app again.';
  expect(repeatLaunch(clock, again, 300)).toBe('Open Clock');
  const original = repeatLaunch(clock, 'Open the first app', 300);
  expect(original).toBe('Open Calculator');
  expect(repeatLaunch(recordLaunch(clock, 'Calculator', 400), again, 500)).toBe(original);
  for (const now of [0, 90200]) expect(repeatLaunch(clock, again, now)).toBe(again);
  expect(repeatLaunch(null, again, 300)).toBe(again);
  expect(repeatLaunch(recordLaunch(clock, 'Notes', 100000), 'Open the first app', 100100)).toBe(
    'Open Notes',
  );
});
