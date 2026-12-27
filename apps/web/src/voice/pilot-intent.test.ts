import { expect, it } from 'vitest';
import { pilotIntent, directRequest } from './pilot-intent.ts';

it('routes explicit exports once and respects chat names', () => {
  const original = 'Pilot mode, export DEMO_COLOR=blue';
  expect(pilotIntent(original, [])).toBe(original);
  expect(directRequest(original, original)).toBe(true);
  expect(pilotIntent('Open the Chrome', [{ id: 'c', title: 'Chrome' }])).toBe('Open the Chrome');
});
it.each([
  ['Close this window.', 'Close this window.'],
  ['Enter full screen', 'Enter full screen'],
  ['Open Calculator.', 'Open Calculator'],
  ['Could you please switch to text edit?', 'Open TextEdit'],
  ['Launch Notes, actually open Finder.', 'Open Finder'],
  ['Pilot mode, open Notes. No, I meant Slack.', 'Open Slack'],
  ['Read window titles in Finder and Notes', 'Read window titles in Finder and Notes'],
  ['Read the display in Calculator', 'Read the display in Calculator'],
])('routes a complete Mac request to a Pilot draft: %s', (speech, task) => {
  expect(pilotIntent(speech, [])).toBe('Pilot mode, ' + task);
});

it('only replaces an open request with another recognised target', () => {
  for (const text of ['Actually, Finder.', 'No, I meant Finder', 'Finder instead.']) {
    expect(pilotIntent(text, [], 'Open Notes', true)).toBe('Pilot mode, Open Finder');
    expect(pilotIntent(text, [])).toBe(text);
  }
  expect(pilotIntent('Open Finder', [], 'Open Notes', true)).toBe('Open Finder');
  expect(pilotIntent('Actually, Finder', [], 'Read Notes', true)).toBe('Actually, Finder');
});

it('preserves chat and ticket commands and never slices off extra instructions', () => {
  const chats = [{ id: 'chat', title: 'Notes' }];
  for (const text of [
    'Open Notes',
    'Open Notes chat',
    'Open ABC-123',
    'Open Notes then send a message',
    'Open Notes, actually close this tab',
    'Open Notes, actually Calculator, instead Mail',
    'Open unknown',
    'What does Calculator do?',
    'Do not open Mail',
  ]) {
    expect(pilotIntent(text, chats)).toBe(text);
  }
  expect(pilotIntent('Open the Notes app.', chats)).toBe('Pilot mode, Open Notes');
});

it.each([
  'Open Zoom for me.',
  'Can you open a Zoom app?',
  'Can you open Zoom app for me',
  'Could you launch Zoom Workplace for me, please?',
  'Open the Zoom app, please.',
])('matches one spoken launch: %s', (text) => {
  const intent = pilotIntent(text, []);
  expect(intent).toBe('Pilot mode, Open Zoom');
  expect(directRequest(text, intent)).toBe(true);
});

it('preserves chat ambiguity and rejects partial launch instructions', () => {
  const chats = [{ id: 'c', title: 'Zoom' }];
  expect(pilotIntent('Open Zoom for me', chats)).toBe('Open Zoom for me');
  expect(pilotIntent('Open the Zoom app for me', chats)).toBe('Pilot mode, Open Zoom');
  for (const text of [
    'Open Zoom for me and join a meeting',
    'Do not open Zoom for me',
    'Open Zoom for me, actually open Notes',
  ]) {
    expect(directRequest(text, 'Pilot mode, Open Zoom')).toBe(false);
  }
});
it.each([
  'export PATH=/tmp',
  'export DEMO_TOKEN=blue',
  'export TEST_A=$(id)',
  'export DEMO_A=blue; echo',
  'export MY_A=blue\nls',
  'export MY_A equalsBlue',
])('rejects unsafe assignments locally: %s', (text) => {
  expect(pilotIntent(text, [])).toBe('Pilot mode, Unsupported Terminal export');
});
