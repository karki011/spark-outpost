import {
  pilotTitleApps,
  conversationalApp,
  pilotCandidate,
  pilotBundleId,
} from '@spark-outpost/contracts';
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

function titleRoute(text: string): PilotRoute | undefined {
  const titles = pilotTitleApps(text);
  if (titles) return { intent: 'read_app', source: 'local', app: titles[0]!, titles };
}

async function advise(
  deps: RouteDeps,
  match: { app: string; request: string; intent: Intent | undefined },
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
    answer.value === 'other' ||
    (match.intent && answer.value !== match.intent) ||
    answer.confidence < minimumConfidence
  )
    return { intent: 'other', source: 'jev' };
  return { intent: answer.value, app: match.app, source: 'jev' };
}

export async function routePilot(
  deps: RouteDeps | null,
  text: string,
  signal: AbortSignal,
): Promise<PilotRoute> {
  signal.throwIfAborted();
  const titles = titleRoute(text);
  if (titles) return titles;
  const exact = pilotCandidate(text);
  if (exact?.local) return { app: exact.app, intent: exact.intent, source: 'local' };
  const match = exact ?? conversationalApp(text);
  if (!match) return unknown;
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
  if (answer?.intent === 'open_app' && !exact) return unknown;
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
  const match = pilotCandidate(text);
  if (!match && source === 'jev' && intent === 'read_app') {
    const candidate = conversationalApp(text);
    if (
      candidate &&
      (!candidate.intent || candidate.intent === intent) &&
      'app' in stored &&
      stored.app === candidate.app
    )
      return { intent, source, app: candidate.app };
    return;
  }
  if (!match || !('app' in stored) || stored.app !== match.app || intent !== match.intent) return;
  if (source === 'local' && !match.local && intent !== 'open_app') return;
  return { source, intent: match.intent, app: match.app };
}
