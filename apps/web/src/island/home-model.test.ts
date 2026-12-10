import { describe, expect, it } from 'vitest';
import { at, event, link } from '../calendar/test-fixtures.ts';
import { homeFocus, leadProgress, meetingOverran } from './home-model.ts';

const standup = event('Standup', at(10), at(10, 30), { link: link('zoom') });
const retro = event('Retro', at(10, 20), at(11), { link: link('zoom') });
const quick = event('Check-in', at(10), at(10, 3), { link: link('zoom') });

describe('homeFocus', () => {
  it('gives a meeting the big card until 5 min past its start', () => {
    expect(homeFocus([], [standup], null, at(10, 4, 59))).toEqual({
      kind: 'meeting',
      events: [standup],
    });
    expect(homeFocus([], [standup], null, at(10, 5))).toEqual({ kind: 'clear' });
  });

  it('stops at the end of a meeting shorter than 5 min', () => {
    expect(homeFocus([], [quick], null, at(10, 2, 59))).toMatchObject({ kind: 'meeting' });
    expect(homeFocus([], [quick], null, at(10, 3))).toEqual({ kind: 'clear' });
  });

  it('lets the next meeting have the card while a late one is still on', () => {
    expect(homeFocus([], [standup, retro], null, at(10, 19))).toEqual({
      kind: 'meeting',
      events: [retro],
    });
  });
});

describe('the meeting lead bar', () => {
  it('fills toward the start and stays calm for the whole meeting', () => {
    expect(leadProgress(standup, at(9, 55))).toBe(0.5);
    expect(leadProgress(standup, at(10))).toBe(1);
    expect(meetingOverran(standup, at(10, 0, 1))).toBe(false);
    expect(meetingOverran(standup, at(10, 30))).toBe(false);
  });

  it('turns to warn only once the meeting runs past its scheduled end', () => {
    expect(meetingOverran(standup, at(10, 30, 1))).toBe(true);
    expect(meetingOverran(quick, at(10, 3, 1))).toBe(true);
  });
});
