import { useRef, useEffect } from 'react';
import type { PilotModel } from './use-pilot.ts';
import {
  refersToApp,
  refersToFirstApp,
  pilotTaskApp,
  pilotCandidate,
  conversationalApp,
  PILOT_READY_MS,
  pilotCorrection,
  pilotInstruction,
} from '@spark-outpost/contracts';
interface LastApp {
  app: string;
  until: number;
}

export function rememberPilot(content: string, now: number): LastApp | null {
  const app =
    pilotTaskApp(content) ?? pilotCandidate(content)?.app ?? conversationalApp(content)?.app;
  return app ? { app, until: now + PILOT_READY_MS } : null;
}

export function followUpTranscript(
  text: string,
  transcript: string,
  recent: { current: LastApp | null },
  draft: boolean,
) {
  const next = pilotCorrection(text) ?? text;
  const resolved = continuePilot(next, recent.current, Date.now());
  if (resolved !== next) return 'Pilot mode, ' + resolved;
  if (!draft && recent.current && Date.now() < recent.current.until && refersToApp(next))
    return 'Pilot mode, ' + next;
  if (!draft && pilotInstruction(transcript) === null) recent.current = null;
  return transcript;
}

export function continuePilot(content: string, recent: LastApp | null, now: number) {
  if (!recent || now >= recent.until || now < recent.until - PILOT_READY_MS) return content;
  return readInApp(content, recent.app);
}

function readInApp(content: string, app: string) {
  const match =
    /^(?:please )?(?:read|check|what is|what’s|what's) (?:the |its )?(window title|selected item|selected row|selected tab|selection|selected|display|duration|file name)(?: there| in it| in that app)?[.?]?$/i.exec(
      content.trim(),
    );
  return match
    ? 'Read the ' + match[1]!.toLowerCase().replace(/^selected$/, 'selected item') + ' in ' + app
    : content;
}

interface Launch extends LastApp {
  first: string;
}
export function recordLaunch(prior: Launch | null, app: string, now: number): Launch {
  return {
    app,
    first: prior && now < prior.until && now >= prior.until - PILOT_READY_MS ? prior.first : app,
    until: now + PILOT_READY_MS,
  };
}
export function repeatLaunch(prior: Launch | null, text: string, now: number) {
  if (!prior || now >= prior.until || now < prior.until - PILOT_READY_MS || !refersToApp(text))
    return text;
  return 'Open ' + (refersToFirstApp(text) ? prior.first : prior.app);
}
export function useRecentPilot(pilot: PilotModel, closed: boolean) {
  const launches = useRef<Launch | null>(null);
  const pendingFirst = useRef<Launch | null>(null);
  const recorded = useRef<string | null>(null);
  const recentPilot = useRef<LastApp | null>(null);
  const clear = () => {
    recentPilot.current = null;
    launches.current = null;
    pendingFirst.current = null;
  };
  const failed = pilot.search && (pilot.search.failed || pilot.search.result?.ok === false);
  useEffect(() => {
    if (
      closed ||
      pilot.stopping ||
      failed ||
      pilot.error ||
      pilot.status === 'cancelled' ||
      pilot.status === 'failed' ||
      pilot.status === 'outcome_unknown'
    ) {
      clear();
      return;
    }
    if (pilot.confirmedLaunch && pilot.requestId && recorded.current !== pilot.requestId) {
      recorded.current = pilot.requestId;
      launches.current = recordLaunch(pendingFirst.current, pilot.confirmedLaunch, Date.now());
      recentPilot.current = launches.current;
    }
  }, [
    closed,
    pilot.stopping,
    failed,
    pilot.error,
    pilot.status,
    pilot.requestId,
    pilot.confirmedLaunch,
  ]);
  return {
    clear,
    prepare: (request: string) => {
      const now = Date.now();
      const named = repeatLaunch(launches.current, request, now);
      const content = continuePilot(named, recentPilot.current, now);
      pendingFirst.current =
        pilotCandidate(content)?.intent === 'open_app' ? launches.current : null;
      launches.current = null;
      recentPilot.current = rememberPilot(content, now);
      return content;
    },
    transcript: (text: string, original: string, draft: boolean) => {
      if (pilot.ready && pilot.sessionApp) {
        const next = pilotCorrection(text) ?? text;
        const read = readInApp(next, pilot.sessionApp);
        if (read !== next) return 'Pilot mode, ' + read;
      }
      const result = recentPilot.current
        ? followUpTranscript(text, original, recentPilot, draft)
        : original;
      if (!recentPilot.current) launches.current = null;
      return result;
    },
  };
}
