import { pilotAppName, pilotAliases, pilotBundleId } from '@spark-outpost/contracts';
import { callJev } from '../advisor/jev-calls.ts';
import { validChoice, type IntakeDeps } from '../advisor/jev-types.ts';
import { requestModel } from '../advisor/jev.ts';
import { advisorEntry } from '../providers/catalog.ts';

type RouteDeps = IntakeDeps & { workspaceId: string };
type Intent = 'open_app' | 'read_app';
type Source = 'local' | 'jev';
export type PilotRoute =
  | { intent: Intent; app: string; source: Source; titles?: string[] }
  | { intent: 'other'; source: Source };

export { pilotBundleId };
const namedApp = new RegExp('\\b(?:' + pilotAliases.join('|') + ')\\b', 'g');
const unknown: PilotRoute = { intent: 'other', source: 'local' };
const deadlineMs = 350;
const minimumConfidence = 0.9;
const questions = {
  intent: {
    type: 'choice',
    instructions:
      'Classify the complete spoken task. ExampleApp stands for a named Mac application. Choose other if uncertain.',
    criteria: {
      open_app: { what: 'Open, launch, switch to or bring forward the named app only.' },
      read_app: {
        what: 'Report visible information from the named app. Several fields from one window count as one read. A constraint not to play or change anything is still read only.',
      },
      other: {
        what: 'Any other intention, no clear request, reported speech, negating the primary request or multiple actions.',
      },
    },
  },
};

interface Candidate {
  app: string;
  request: string;
  intent: Intent;
  local: boolean;
}

function titleRoute(text: string): PilotRoute | undefined {
  if (text.length > 180 || /[^a-zA-Z ,.?'’]/u.test(text)) return;
  const match =
    /^(?:please )?(?:read|tell me|what is|what are|what's) (?:the )?(?:current )?window titles? (?:in|of|from) (.+?)[.?]?$/.exec(
      text.trim().toLowerCase().replaceAll('’', "'").replace(/ +/g, ' '),
    );
  if (!match) return;
  const titles: string[] = [];
  for (const name of match[1]!.split(/,? (?:and then|then|and) /)) {
    const app = pilotAppName(name);
    if (!app || titles.includes(app) || titles.length >= 3) return;
    titles.push(app);
  }
  return { intent: 'read_app', source: 'local', app: titles[0]!, titles };
}

function candidate(text: string): Candidate | null {
  if (text.length > 180 || /[^a-zA-Z ,.?’']/u.test(text)) return null;
  const normalized = text.trim().toLowerCase().replaceAll('’', "'").replace(/ +/g, ' ');
  const [name, extra] = normalized.match(namedApp) ?? [];
  const app = name && pilotAppName(name);
  if (!app || extra) return null;
  const request = normalized.replace(name, 'ExampleApp');
  const phrase = request
    .replace(/[.?]$/, '')
    .replace(/^(?:(?:can|could|would) you |please,? )/, '')
    .replace(/,? please$/, '');
  if (
    /^(?:open|launch|switch to|activate|switch over to) (?:the )?ExampleApp(?: app)?$/.test(phrase)
  )
    return { app, request, intent: 'open_app', local: true };
  const conversational = phrase
    .replace(/^(?:i'd like to |i would like to )/, '')
    .replace(/\b(?:the )?ExampleApp app\b/, 'ExampleApp')
    .replace(/ for me$/, '');
  if (
    /^(?:open|launch|pull up|show me|go to|take me to|start|bring up|switch (?:over )?to) ExampleApp$/.test(
      conversational,
    ) ||
    /^bring ExampleApp (?:to the front|to the foreground|forward)$/.test(conversational)
  )
    return { app, request, intent: 'open_app', local: false };
  if (
    /^read (?:ExampleApp|(?:the )?(?:current )?(?:result|expression and result|display|title|window title|selection|selected item|selected row|selected tab|file name|duration|text|contents) (?:in|of|from) ExampleApp)(?:,? do not change anything)?$/.test(
      phrase,
    ) ||
    /^in ExampleApp,? read the file name, elapsed time,? and duration(?:,? do not play it)?$/.test(
      phrase,
    )
  )
    return { app, request, intent: 'read_app', local: true };
  if (
    /^(?:what does ExampleApp (?:say|show)|tell me what ExampleApp shows)$/.test(conversational) ||
    /^(?:read )?(?:what is|what's) (?:(?:visible|shown|showing) )?in ExampleApp$/.test(
      conversational,
    ) ||
    /^what (?:number|value|text) is (?:showing|displayed|visible) in ExampleApp$/.test(
      conversational,
    ) ||
    /^(?:tell me|read|what is|what's) the (?:active |current |displayed )?(?:file name|duration|result|value|window title|document title|subject line)(?: shown)? in ExampleApp$/.test(
      conversational,
    ) ||
    /^in ExampleApp,? (?:what is|what's) the (?:window title|document title|file name|duration|result)$/.test(
      conversational,
    )
  )
    return { app, request, intent: 'read_app', local: false };
  return null;
}

async function advise(
  deps: RouteDeps,
  match: Candidate,
  signal: AbortSignal,
  timeoutMs: number,
): Promise<PilotRoute | null> {
  const { rows } = await deps.db.query<{ model: string | null }>(
    `SELECT model FROM advisor_connections
     WHERE workspace_id = $1 AND advisor = 'jev' AND disconnected_at IS NULL`,
    [deps.workspaceId],
  );
  if (!rows[0] || signal.aborted) return null;
  const model = rows[0].model ?? advisorEntry('jev').defaultModel;
  const call = await callJev(
    { deps, model },
    () => ({ state: { request: match.request }, questions }),
    signal,
    { timeoutMs, pauseOnFailure: false },
  );
  if (!call.response) return null;
  const answer = validChoice(call.response, 'intent', ['open_app', 'read_app', 'other']);
  if (
    call.response.model !== requestModel(model) ||
    !answer ||
    answer.value !== match.intent ||
    answer.confidence < minimumConfidence
  )
    return { intent: 'other', source: 'jev' };
  return { intent: match.intent, app: match.app, source: 'jev' };
}

export async function routePilot(
  deps: RouteDeps | null,
  text: string,
  signal: AbortSignal,
): Promise<PilotRoute> {
  signal.throwIfAborted();
  const titles = titleRoute(text);
  if (titles) return titles;
  const match = candidate(text);
  if (!match) return unknown;
  if (match.local) return { app: match.app, intent: match.intent, source: 'local' };
  if (!deps) return unknown;
  const timeoutMs = Math.min(deadlineMs, deps.timeoutMs ?? deadlineMs);
  const stop = AbortSignal.any([signal, AbortSignal.timeout(timeoutMs)]);
  const expired = new Promise<null>((resolve) =>
    stop.addEventListener('abort', () => resolve(null), { once: true }),
  );
  const answer = await Promise.race([
    advise(deps, match, stop, timeoutMs).catch(() => null),
    expired,
  ]);
  signal.throwIfAborted();
  return answer ?? unknown;
}

export function validatedPilotRoute(text: string, stored: unknown): PilotRoute | undefined {
  if (!stored || typeof stored !== 'object' || !('intent' in stored) || !('source' in stored))
    return;
  const { source, intent } = stored;
  if (source !== 'local' && source !== 'jev') return;
  if ('titles' in stored) {
    const expected = titleRoute(text);
    if (
      expected?.intent !== 'read_app' ||
      source !== 'local' ||
      intent !== 'read_app' ||
      !('app' in stored) ||
      expected.app !== stored.app ||
      JSON.stringify(stored.titles) !== JSON.stringify(expected.titles)
    )
      return;
    return expected;
  }
  if (intent === 'other') return { intent, source };
  const match = candidate(text);
  if (!match || !('app' in stored) || stored.app !== match.app || intent !== match.intent) return;
  if (source === 'local' && !match.local) return;
  return { source, intent: match.intent, app: match.app };
}
