import { useRef, useEffect } from 'react';
import type { PilotModel } from './use-pilot.ts';
import {
  refersToApp,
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

export function useRecentPilot(pilot: PilotModel) {
  const recentPilot = useRef<LastApp | null>(null);
  useEffect(() => {
    if (
      !pilot.replacing &&
      !pilot.draft &&
      (pilot.stopping ||
        pilot.status === 'cancelled' ||
        pilot.status === 'failed' ||
        pilot.status === 'outcome_unknown')
    )
      recentPilot.current = null;
  }, [pilot.replacing, pilot.draft, pilot.stopping, pilot.status]);
  return {
    clear: () => {
      recentPilot.current = null;
    },
    prepare: (request: string) => {
      const now = Date.now();
      const content = continuePilot(request, recentPilot.current, now);
      if (!refersToApp(content)) recentPilot.current = rememberPilot(content, now);
      return content;
    },
    transcript: (text: string, original: string, draft: boolean) => {
      if (pilot.ready && pilot.sessionApp) {
        const next = pilotCorrection(text) ?? text;
        const read = readInApp(next, pilot.sessionApp);
        if (read !== next) return 'Pilot mode, ' + read;
      }
      return recentPilot.current
        ? followUpTranscript(text, original, recentPilot, draft)
        : original;
    },
  };
}
