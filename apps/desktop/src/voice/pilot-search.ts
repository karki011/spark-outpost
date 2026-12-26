import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import {
  parsePilotSearch,
  pilotCorrection,
  pilotInstruction,
  type PilotSearch,
  type VoiceEvent,
} from '@spark-outpost/contracts';

const execute = promisify(execFile);

const browsers = {
  Chrome: {
    path: '/Applications/Google Chrome.app',
    requirement:
      'identifier "com.google.Chrome" and anchor apple generic and certificate leaf[subject.OU] = "EQHXZ8M8AV"',
  },
  Safari: {
    path: '/Applications/Safari.app',
    requirement: 'identifier "com.apple.Safari" and anchor apple',
  },
};

async function verify(browser: PilotSearch['browser']) {
  const { path, requirement } = browsers[browser];
  await execute('/usr/bin/codesign', ['-v', '-R=' + requirement, path], { timeout: 5000 });
}

async function launch(path: string, url: string) {
  await execute('/usr/bin/open', ['-a', path, url], { timeout: 5000 });
}

export function createPilotSearch(
  allowed: (signal: AbortSignal) => Promise<boolean>,
  verifyBrowser = verify,
  open = launch,
) {
  let pending: PilotSearch | null = null;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let controller: AbortController | undefined;
  function clear() {
    clearTimeout(timer);
    pending = null;
    controller?.abort();
    controller = undefined;
  }
  function observe(event: VoiceEvent) {
    if (event.kind === 'wakeStop' || event.kind === 'press' || event.kind === 'speakerRejected')
      clear();
    if (event.kind !== 'wake' && event.kind !== 'final') return;
    if (event.kind === 'wake' && event.meetingId) return clear();
    const content =
      event.kind === 'wake' ? pilotCorrection(event.text) : pilotInstruction(event.text);
    if (event.kind === 'wake' && content === null) return;
    clear();
    pending = content ? parsePilotSearch(content) : null;
    if (pending) timer = setTimeout(clear, 90000);
  }
  async function run(content: unknown, ready: () => boolean) {
    if (content === null) clear();
    const search = typeof content === 'string' ? parsePilotSearch(content) : null;
    const expired = { ok: false, message: 'Ask again to start a new search.' };
    if (
      !search ||
      !pending ||
      search.browser !== pending.browser ||
      search.query !== pending.query ||
      !ready()
    )
      return expired;
    pending = null;
    controller = new AbortController();
    const { signal } = controller;
    try {
      await verifyBrowser(search.browser);
      if (signal.aborted || !ready()) return expired;
      if (!(await allowed(signal)))
        return { ok: false, message: 'Turn on Mac control in Settings to search.' };
      if (signal.aborted || !ready()) return expired;
      const url = new URL('https://www.youtube.com/results');
      url.searchParams.set('search_query', search.query);
      await open(browsers[search.browser].path, url.href);
      return { ok: true, message: `Opened a YouTube search in ${search.browser}.` };
    } catch {
      return signal.aborted
        ? expired
        : {
            ok: false,
            message: `Couldn’t open the search. Check that ${search.browser} is installed in Applications.`,
          };
    } finally {
      if (!signal.aborted) clear();
    }
  }
  return { clear, observe, run };
}
