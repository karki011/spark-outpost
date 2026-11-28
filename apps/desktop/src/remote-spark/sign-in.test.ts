import { beforeEach, describe, expect, it, vi } from 'vitest';
import { REMOTE_DEVICE_COOKIE } from '@spark-outpost/contracts';
import { SIGN_IN_NOTE, STRIP_HEIGHT, STRIP_NOTE_HEIGHT } from './strip.ts';
import {
  CUSTOM,
  ID,
  open,
  remoteView,
  sessionOf,
  settle,
  SIGN_IN,
  startDesk,
  stripHtml,
  stripView,
  type Desk,
} from './surface.fixture.ts';

vi.mock('electron', async () => (await import('./electron.fixture.ts')).fakeElectron);

const IDP = 'https://dash.cloudflare.com/oauth2/auth?client_id=1';
const PAIR = `https://${CUSTOM}/api/remote/pair`;
const custom = { ...open, hostname: CUSTOM };

let at: Desk;
const page = () => remoteView(at.main).webContents;
const phases = () =>
  at.posted.filter((message) => (message as { kind: string }).kind === 'remote-spark:phase');
const phase = (value: string | null) => ({ kind: 'remote-spark:phase', id: ID, phase: value });

beforeEach(async () => {
  at = startDesk();
  at.bridge.receive(custom);
  await settle();
});

describe('Cloudflare’s sign-in page in a remote Spark view', () => {
  it('refuses another sign-in option instead of opening it in a browser', () => {
    page().shows(SIGN_IN);
    expect(page().navigates(IDP)).toBe(false);
    expect(page().windowOpen(IDP)).toBe('deny');
    expect(at.external).toEqual([]);
    expect(page().navigates(`${new URL(SIGN_IN).origin}/cdn-cgi/access/verify-code`)).toBe(true);
    expect(page().navigates(`https://${CUSTOM}/cdn-cgi/access/authorized`)).toBe(true);
  });

  it('opens a link from the other computer’s own page in the default browser', () => {
    page().shows(SIGN_IN);
    page().shows(`https://${CUSTOM}/`);
    expect(page().navigates('https://example.com/docs')).toBe(false);
    expect(at.external).toEqual(['https://example.com/docs']);
  });

  it('shows a note in a taller strip while signing in, and clears it after', () => {
    expect(stripHtml(at.main)).not.toContain('<p>');
    page().shows(SIGN_IN);
    expect(stripHtml(at.main)).toContain(`<p>${SIGN_IN_NOTE}</p>`);
    const noted = STRIP_HEIGHT + STRIP_NOTE_HEIGHT;
    expect(stripView(at.main).bounds?.height).toBe(noted);
    expect(remoteView(at.main).bounds).toEqual({
      x: 0,
      y: noted,
      width: 1440,
      height: 900 - noted,
    });

    const loads = stripView(at.main).webContents.loaded.length;
    page().shows(`${new URL(SIGN_IN).origin}/cdn-cgi/access/verify-code`);
    expect(stripView(at.main).webContents.loaded).toHaveLength(loads);

    page().shows(`https://${CUSTOM}/`);
    expect(stripHtml(at.main)).not.toContain('<p>');
    expect(stripView(at.main).bounds?.height).toBe(STRIP_HEIGHT);
    expect(remoteView(at.main).bounds?.y).toBe(STRIP_HEIGHT);
  });

  it('hides the other sign-in options on that page only', () => {
    page().shows(`https://${CUSTOM}/`);
    expect(page().styled).toEqual([]);
    page().shows(SIGN_IN);
    expect(page().styled).toHaveLength(1);
    expect(page().styled[0]).toContain('a.js-idp');
    expect(page().styled[0]).toContain('display:none');
  });
});

describe('telling the API which step an unpaired computer is on', () => {
  it('reports signing in, then confirming, then nothing once the cookie arrives', () => {
    expect(phases()).toEqual([]);
    page().shows(SIGN_IN);
    page().shows(`${new URL(SIGN_IN).origin}/cdn-cgi/access/verify-code`);
    expect(phases()).toEqual([phase('signing-in')]);

    page().shows(`https://${CUSTOM}/`);
    expect(phases()).toEqual([phase('signing-in'), phase(null)]);

    sessionOf(at.main).completes('POST', PAIR, 200);
    sessionOf(at.main).completes('POST', PAIR, 200);
    expect(phases().at(-1)).toEqual(phase('confirming'));
    expect(phases()).toHaveLength(3);

    sessionOf(at.main).cookies.hostSets(REMOTE_DEVICE_COOKIE, CUSTOM, 'paired');
    expect(at.posted.slice(-2)).toEqual([
      { kind: 'remote-spark:cookie', id: ID, hostname: CUSTOM, value: 'paired' },
      phase(null),
    ]);
  });

  it('stops saying confirming once the other computer refuses or forgets the request', () => {
    const session = sessionOf(at.main);
    session.completes('POST', PAIR, 200);
    session.completes('POST', `${PAIR}/claim`, 200);
    expect(phases()).toEqual([phase('confirming')]);
    session.completes('POST', `${PAIR}/claim`, 410);
    expect(phases()).toEqual([phase('confirming'), phase(null)]);
  });

  it('counts only an accepted POST to the pairing route', () => {
    const session = sessionOf(at.main);
    session.completes('POST', PAIR, 429);
    session.completes('GET', PAIR, 200);
    session.completes('POST', `${PAIR}/claim`, 200);
    expect(phases()).toEqual([]);
  });

  it('reports nothing for a computer that is already paired', async () => {
    at.bridge.receive({ kind: 'remote-spark:close', id: ID });
    await settle();
    at.posted.length = 0;
    at.bridge.receive({ ...custom, cookie: 'saved-value' });
    await settle();
    sessionOf(at.main).completes('POST', PAIR, 200);
    expect(phases()).toEqual([]);
  });

  it('clears the step when the view closes, and stops watching the session', () => {
    const session = sessionOf(at.main);
    page().shows(SIGN_IN);
    expect(session.watchesCompleted()).toBe(true);
    at.host.dispose();
    expect(phases()).toEqual([phase('signing-in'), phase(null)]);
    expect(session.watchesCompleted()).toBe(false);
    session.completes('POST', PAIR, 200);
    expect(phases()).toHaveLength(2);
  });
});
