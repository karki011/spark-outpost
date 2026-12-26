import { useRef, useEffect } from 'react';
import type { PilotModel } from './use-pilot.ts';
import {
  pilotTitleApps,
  pilotAppName,
  pilotCorrection,
  pilotInstruction,
} from '@spark-outpost/contracts';
interface LastApp {
  app: string;
  until: number;
}

export function rememberPilot(content: string, now: number): LastApp | null {
  const titles = pilotTitleApps(content);
  if (titles) return titles.length === 1 ? { app: titles[0]!, until: now + 90000 } : null;
  const match =
    /^(?:please )?(?:(?:open|launch|activate|switch (?:over )?to|read) |read (?:the )?(?:current )?(?:selected item|selected row|selected tab|selection|display|duration|file name) (?:in|of|from) )([a-z]+(?: [a-z]+){0,2})[.?]?$/i.exec(
      content.trim(),
    );
  const app = match && pilotAppName(match[1]!);
  return app ? { app, until: now + 90000 } : null;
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
  if (!draft && pilotInstruction(transcript) === null) recent.current = null;
  return transcript;
}

export function continuePilot(content: string, recent: LastApp | null, now: number) {
  if (!recent || now >= recent.until || now < recent.until - 90000) return content;
  const match =
    /^(?:please )?(?:read|check|what is|what’s|what's) (?:the |its )?(window title|selected item|selected row|selected tab|selection|selected|display|duration|file name)(?: there| in it| in that app)?[.?]?$/i.exec(
      content.trim(),
    );
  return match
    ? 'Read the ' +
        match[1]!.toLowerCase().replace(/^selected$/, 'selected item') +
        ' in ' +
        recent.app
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
      recentPilot.current = rememberPilot(content, now);
      return content;
    },
    transcript: (text: string, original: string, draft: boolean) =>
      recentPilot.current ? followUpTranscript(text, original, recentPilot, draft) : original,
  };
}
