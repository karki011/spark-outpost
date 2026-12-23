import { describe, expect, it } from 'vitest';
import {
  REMOTE_SWITCH_DEFAULTS,
  REMOTE_SWITCH_GROUPS,
  REMOTE_SWITCH_LABELS,
  type RemoteSwitch,
} from '@spark-outpost/contracts';
import {
  groupCount,
  labelsByState,
  OTHER_COMPUTERS_NOTE,
  switchWaitsOn,
  SHOWN_SWITCHES,
  shownGroups,
} from './switch-groups.ts';

const ALL = Object.keys(REMOTE_SWITCH_LABELS) as RemoteSwitch[];

describe('switch groups', () => {
  it('puts every switch in exactly one group', () => {
    const grouped = REMOTE_SWITCH_GROUPS.flatMap((group) => group.switches);
    expect([...grouped].sort()).toEqual([...ALL].sort());
  });

  it('shows every shown switch exactly once and hides the same switches as before', () => {
    const shown = shownGroups().flatMap((group) => group.switches);
    expect([...shown].sort()).toEqual([...SHOWN_SWITCHES].sort());
    expect(shown).not.toContain('devices');
    expect(shown).not.toContain('passkeys');
    expect(shown).toHaveLength(16);
    expect(shownGroups().find((group) => group.id === 'high-risk')?.switches).toContain(
      'meetingAssistant',
    );
    expect(REMOTE_SWITCH_DEFAULTS.meetingAssistant).toBe(false);
  });

  it('keeps the groups in risk order', () => {
    expect(shownGroups().map((group) => group.id)).toEqual(['everyday', 'setup', 'high-risk']);
  });
});

describe('group count', () => {
  const ids: RemoteSwitch[] = ['notifications', 'terminal', 'artifacts'];
  const off = {
    ...REMOTE_SWITCH_DEFAULTS,
    notifications: false,
    terminal: false,
    artifacts: false,
  };

  it('says all off, all on or how many are on', () => {
    expect(groupCount(ids, off)).toBe('All off');
    expect(groupCount(ids, { ...off, terminal: true })).toBe('1 of 3 on');
    expect(groupCount(ids, { ...off, terminal: true, notifications: true })).toBe('2 of 3 on');
    expect(groupCount(ids, { ...off, terminal: true, notifications: true, artifacts: true })).toBe(
      'All on',
    );
  });
});

describe('the away-from-the-Mac preference', () => {
  it('is not counted or listed as something a device may do', () => {
    const ids: RemoteSwitch[] = ['notifications', 'notifyAwayOnly'];
    const switches = { ...REMOTE_SWITCH_DEFAULTS, notifications: false, notifyAwayOnly: true };
    expect(groupCount(ids, switches)).toBe('All off');
    const { allowed, off } = labelsByState(switches);
    expect([...allowed, ...off]).not.toContain(REMOTE_SWITCH_LABELS.notifyAwayOnly);
  });
});

describe('seeing other computers', () => {
  it('is an everyday switch that is off until turned on and says what it shows', () => {
    const everyday = REMOTE_SWITCH_GROUPS.find((group) => group.id === 'everyday')!;
    expect(everyday.switches).toContain('otherComputers');
    expect(REMOTE_SWITCH_DEFAULTS.otherComputers).toBe(false);
    expect(REMOTE_SWITCH_LABELS.otherComputers).toBe('See your other computers');
    expect(labelsByState(REMOTE_SWITCH_DEFAULTS).off).toContain('See your other computers');
    expect(OTHER_COMPUTERS_NOTE).toBe(
      'Shows a paired device the names and addresses of the computers saved here, as links. Each computer still asks that device to pair.',
    );
  });
});

describe('labels by state', () => {
  it('splits the shown switches into allowed and off', () => {
    const { allowed, off } = labelsByState({ ...REMOTE_SWITCH_DEFAULTS, reset: false });
    expect(off).toContain(REMOTE_SWITCH_LABELS.reset);
    expect(off).toContain(REMOTE_SWITCH_LABELS.terminal);
    expect(allowed).toContain(REMOTE_SWITCH_LABELS.settings);
    expect(allowed).not.toContain(REMOTE_SWITCH_LABELS.reset);
    expect(allowed.length + off.length).toBe(SHOWN_SWITCHES.length - 1);
  });
});

describe('switches that wait on another', () => {
  it('holds Share artifacts off until Open artifacts is on, and never locks it on', () => {
    const off = { ...REMOTE_SWITCH_DEFAULTS, artifacts: false, artifactShare: false };
    expect(switchWaitsOn('artifactShare', off)).toBe(true);
    expect(switchWaitsOn('artifactShare', { ...off, artifacts: true })).toBe(false);
    expect(switchWaitsOn('artifactShare', { ...off, artifactShare: true })).toBe(false);
    expect(switchWaitsOn('artifacts', off)).toBe(false);
  });

  it('holds the notification choices until notifications are on', () => {
    const off = { ...REMOTE_SWITCH_DEFAULTS, notifications: false, notifyUpdates: false };
    expect(switchWaitsOn('notifyUpdates', off)).toBe(true);
    expect(switchWaitsOn('notifyUpdates', { ...off, notifications: true })).toBe(false);
  });
});
