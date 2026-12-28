import { expect, it } from 'vitest';
import { continuePilot, rememberPilot, followUpTranscript } from './pilot-context.ts';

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
