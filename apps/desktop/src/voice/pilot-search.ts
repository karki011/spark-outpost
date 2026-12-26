import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import {
  parsePilotSearch,
  pilotCloseTab,
  pilotCorrection,
  pilotPosition,
  pilotInstruction,
  type PilotSearch,
  type VoiceEvent,
} from '@spark-outpost/contracts';

import { inspectTab } from './close-tab.ts';
import { selectVideo } from './youtube.ts';

export function createLocalPilotSearch(
  path: string,
  allowed: (signal: AbortSignal) => Promise<boolean>,
) {
  return createPilotSearch(
    allowed,
    verify,
    launch,
    (query, index, signal) => selectVideo(path, query, index, signal),
    (browser, signal) => inspectTab(path, browser, signal),
  );
}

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
  select?: (search: PilotSearch, position: number, signal: AbortSignal) => Promise<string | null>,
  inspect?: (browser: string, signal: AbortSignal) => ReturnType<typeof inspectTab>,
) {
  let closing: string | null = null;
  let pending: PilotSearch | null = null;
  let recent: { search: PilotSearch; until: number } | null = null;
  let position: number | null = null;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let controller: AbortController | undefined;
  function clear(keep = false) {
    if (!keep) recent = null;

    closing = null;
    position = null;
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
    if (event.kind === 'wake' && content === null) {
      if (!pending) clear();
      return;
    }
    const ordinal = content ? pilotPosition(content) : null;
    clear(!!ordinal);
    closing = content && inspect ? pilotCloseTab(content) : null;
    if (closing) {
      timer = setTimeout(clear, 5000);
      return;
    }
    position = ordinal;
    pending = ordinal
      ? recent && Date.now() < recent.until
        ? recent.search
        : null
      : content
        ? parsePilotSearch(content)
        : null;
    if (pending) timer = setTimeout(clear, 90000);
  }
  async function run(content: unknown, ready: () => boolean) {
    if (content === null) clear();
    if (closing && inspect && typeof content === 'string' && pilotCloseTab(content) === closing) {
      clearTimeout(timer);
      const browser = closing;
      closing = null;
      controller = new AbortController();
      const { signal } = controller;
      const unavailable = {
        ok: false,
        message:
          'Couldn’t verify the selected tab. Check Mac control and keep at least two tabs open.',
      };
      try {
        if (!ready() || !(await allowed(signal)) || signal.aborted || !ready()) return unavailable;
        const tab = await inspect(browser, signal);
        if (
          !tab ||
          signal.aborted ||
          !ready() ||
          !(await allowed(signal)) ||
          signal.aborted ||
          !ready()
        )
          return unavailable;
        if (await tab.close())
          return { ok: true, message: 'Verified the tab closed in ' + tab.name + '.' };
        return {
          ok: false,
          message: 'Could not verify closure. Check ' + tab.name + ' before trying again.',
        };
      } catch {
        return { ok: false, message: 'Check the browser before trying again.' };
      } finally {
        if (!signal.aborted) clear();
      }
    }
    const ordinal = typeof content === 'string' ? pilotPosition(content) : null;
    const search = ordinal
      ? pending
      : typeof content === 'string'
        ? parsePilotSearch(content)
        : null;
    const expired = { ok: false, message: 'Ask again to start a new browser action.' };
    if (
      !search ||
      ordinal !== position ||
      (ordinal && (!recent || Date.now() >= recent.until)) ||
      !pending ||
      search.browser !== pending.browser ||
      search.query !== pending.query ||
      !ready()
    )
      return expired;
    pending = null;
    recent = null;
    controller = new AbortController();
    const { signal } = controller;
    try {
      await verifyBrowser(search.browser);
      if (signal.aborted || !ready()) return expired;
      if (!(await allowed(signal)))
        return { ok: false, message: 'Turn on Mac control in Settings to search.' };
      if (signal.aborted || !ready()) return expired;
      if (ordinal) {
        const id = await select?.(search, ordinal, signal);
        if (signal.aborted || !ready()) return expired;
        if (!id || !/^[A-Za-z0-9_-]{11}$/.test(id))
          return {
            ok: false,
            message: 'Keep the original YouTube results tab selected and try a new search.',
          };
        await open(browsers[search.browser].path, 'https://www.youtube.com/watch?v=' + id);
        return { ok: true, message: 'Opened video ' + ordinal + ' in ' + search.browser + '.' };
      }
      const url = new URL('https://www.youtube.com/results');
      url.searchParams.set('search_query', search.query);
      await open(browsers[search.browser].path, url.href);
      if (!signal.aborted && ready()) recent = { search, until: Date.now() + 90000 };
      return { ok: true, message: `Opened a YouTube search in ${search.browser}.` };
    } catch {
      return signal.aborted
        ? expired
        : {
            ok: false,
            message: `Couldn’t open the search. Check that ${search.browser} is installed in Applications.`,
          };
    } finally {
      if (!signal.aborted) {
        clear(true);
        if (recent) timer = setTimeout(clear, 90000);
      }
    }
  }
  return {
    clear,
    observe,
    run,
    context: (text: string) =>
      position && position === pilotPosition(text) && recent && Date.now() < recent.until
        ? pending
        : null,
  };
}
