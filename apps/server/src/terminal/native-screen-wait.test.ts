import { describe, expect, it } from 'vitest';
import { menuOpen } from './remote/native-remote.ts';
import {
  MENU_POLLS,
  NO_SCREEN_WAIT,
  screenWaitStep,
  type Held,
  type ScreenWait,
  MENU_REASON,
} from './native-screen-wait.ts';
import { STARTING_REASON } from './native-launch-checks.ts';

const TRUST_PROMPT = [
  'Accessing workspace:',
  '',
  '/private/tmp/notes/.spark/worktrees/01a26cb8',
  '',
  'Quick safety check: Is this a project you created or one you trust?',
  '',
  'Claude Code’ll be able to read, edit, and execute files here.',
  '',
  'Security guide',
  '',
  '❯ No, exit',
  '  Yes, I trust this folder and its repository',
  '',
  'enter to confirm · esc to cancel',
].join('\n');

const WORKING = [
  '❯ Run the shell command sleep 30, then add a one-line comment.',
  '',
  '✻ Churning… (12s · esc to interrupt)',
  '',
  '────────────────',
  '❯ ',
].join('\n');

const LAUNCHED: Held = { state: 'unknown', reason: STARTING_REASON };

function polls(screens: readonly string[], row: Held = LAUNCHED) {
  let wait: ScreenWait = NO_SCREEN_WAIT;
  let current = row;
  const changes: string[] = [];
  for (const screen of screens) {
    const step = screenWaitStep(current, wait, menuOpen(screen), 0);
    wait = { held: step.held, seen: step.seen, hookWaits: step.hookWaits };
    if (step.next) {
      current = { ...current, ...step.next };
      changes.push(step.next.state);
    }
  }
  return { changes, current };
}

describe('a CLI menu on a Terminal session’s screen', () => {
  it('reads the folder-trust prompt as waiting for the user, and a working screen as not', () => {
    expect(menuOpen(TRUST_PROMPT)).toBe(true);
    expect(menuOpen(WORKING)).toBe(false);
  });

  it('marks the session waiting once the menu stays up, and puts it back when it goes', () => {
    const shown = Array.from({ length: MENU_POLLS }, () => TRUST_PROMPT);
    expect(polls([TRUST_PROMPT]).changes).toEqual([]);
    expect(polls(shown).changes).toEqual(['waiting_for_input']);
    expect(polls(shown).current.reason).toBe(MENU_REASON);
    const answered = polls([...shown, TRUST_PROMPT, WORKING]);
    expect(answered.changes).toEqual(['waiting_for_input', 'unknown']);
    expect(answered.current).toEqual(LAUNCHED);
  });

  it('never replaces a permission request the hooks reported', () => {
    const asking = { state: 'waiting_for_permission' as const, reason: null };
    expect(polls([TRUST_PROMPT, TRUST_PROMPT, TRUST_PROMPT], asking).changes).toEqual([]);
  });

  it('lets a hook’s newer state stand instead of putting the old one back', () => {
    const held = { held: { state: 'working' as const, reason: null }, seen: 0, hookWaits: 0 };
    const step = screenWaitStep({ state: 'ready', reason: null }, held, false, 0);
    expect(step).toEqual({ next: null, ...NO_SCREEN_WAIT });
  });

  it('keeps a wait a hook reported while the menu was up, after the menu goes', () => {
    const held = { held: { state: 'working' as const, reason: null }, seen: 0, hookWaits: 3 };
    const asked = { state: 'waiting_for_input' as const, reason: null };
    expect(screenWaitStep(asked, held, false, 4)).toEqual({
      next: null,
      ...NO_SCREEN_WAIT,
      hookWaits: 4,
    });
    expect(screenWaitStep(asked, held, false, 3).next).toEqual(held.held);
  });
});
