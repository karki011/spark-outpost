import { classifyBrowserUrl, parseBrowserUrl } from '@spark-outpost/contracts';
import { SparkToolError, type SparkToolContext } from '../../tool.ts';
import { macSession } from '../mac/context.ts';
import type { PageFacts } from './read-flow.ts';

export function pilotAddress(url: string) {
  const kind = classifyBrowserUrl(url);
  const parsed = parseBrowserUrl(url);
  if (
    !parsed ||
    (kind !== 'external' && kind !== 'local') ||
    /[?#]/.test(url) ||
    parsed.pathname.length > 500 ||
    parsed.origin.length > 300
  )
    throw new SparkToolError(
      'Pilot needs an HTTP(S) address with a short path and no query or fragment.',
    );
}

export async function pilotTarget(context: SparkToolContext, tab: string | undefined) {
  if (!context.scope.pilot) return;
  await macSession(context);
  if (!tab)
    throw new SparkToolError('Use the tab id from spark_browser_open in this Pilot request.');
}

export function checkPilotPage(page: PageFacts, tab: string | undefined) {
  if (page.owner !== 'agent' || page.tabId !== tab)
    throw new SparkToolError('Pilot can only use its own tab.');
  pilotAddress(page.url);
}
