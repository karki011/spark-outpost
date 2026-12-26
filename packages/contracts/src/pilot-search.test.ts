import { expect, it } from 'vitest';
import {
  pilotPosition,
  parsePilotSearch,
  pilotCorrection,
  pilotInstruction,
} from './pilot-search.ts';

it.each([
  ['Open Chrome, go to YouTube, and search for best Nepali songs.', 'Chrome', 'best Nepali songs'],
  ['In Safari, search YouTube for नेपाली गीत!', 'Safari', 'नेपाली गीत'],
  ['Please open Google Chrome and search on You Tube for R&B.', 'Chrome', 'R&B'],
  ['Launch Safari. Open YouTube. Search for music.', 'Safari', 'music'],
])('recognizes one explicit search in %s', (spoken, browser, query) => {
  expect(parsePilotSearch(spoken)).toEqual({ browser, query });
  expect(pilotCorrection(spoken)).toBe(spoken);
  expect(pilotInstruction(spoken)).toBeNull();
  expect(pilotInstruction('Pilot mode, ' + spoken)).toBe(spoken);
});

it.each([
  'Do not open Chrome and search YouTube for songs',
  'Open Firefox and search YouTube for songs',
  'Open Chrome and search Google for songs',
  'Open Safari and search YouTube for songs then play the first one',
  'In Safari search YouTube for https://example.org',
  'Open Safari and search YouTube for songs&next=foo',
  'Open Safari and search YouTube for songs\nopen Mail',
  'In Safari search YouTube for songs\u202e',
  'In Safari search YouTube for ',
  'In Safari search YouTube for ' + 'a'.repeat(141),
])('does not specialize %s', (text) => expect(parsePilotSearch(text)).toBeNull());

it('only accepts single explicit playback requests', () => {
  expect(pilotPosition('Play the second one.')).toBe(2);
  expect(pilotPosition('play video 3')).toBe(3);
  for (const text of [
    'Play the sixth one',
    'Play the second one then send it',
    'Do not play video 1',
    'Play 2nd one and subscribe',
    'play 3th one',
  ])
    expect(pilotPosition(text)).toBeNull();
});

it('recognizes spoken corrections without treating unrelated speech as a replacement', () => {
  expect(pilotCorrection('No, I meant open Dictionary')).toBe('open Dictionary');
  expect(pilotCorrection('Change that to open Finder')).toBe('open Finder');
  expect(pilotCorrection('I meant to mention that yesterday')).toBeNull();
});
