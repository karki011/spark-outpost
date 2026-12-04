import type { Session, WebContents } from 'electron';
import { browserOrigin, classifyBrowserUrl, parseBrowserUrl } from '@spark-outpost/contracts';
import { SITE_ICON_CHARS_MAX } from './site-icons.ts';

const ICON_BYTES_MAX = 200_000;
const FETCH_TIMEOUT_MS = 8000;
const CANDIDATES_MAX = 3;
const IMAGE_TYPES = new Set([
  'image/png',
  'image/jpeg',
  'image/gif',
  'image/webp',
  'image/x-icon',
  'image/vnd.microsoft.icon',
  'image/svg+xml',
]);

type IconFetch = Pick<Session, 'fetch'>['fetch'];

export function iconCandidates(urls: readonly string[], blockedPorts: ReadonlySet<number>) {
  return urls
    .filter((url) => {
      const kind = classifyBrowserUrl(url);
      if (kind !== 'local' && kind !== 'external') return false;
      const parsed = parseBrowserUrl(url);
      const port = parsed?.port ? Number(parsed.port) : null;
      return parsed !== null && (port === null || !blockedPorts.has(port));
    })
    .slice(0, CANDIDATES_MAX);
}

function typeOf(header: string | null, url: string): string | null {
  const type = (header ?? '').split(';')[0]!.trim().toLowerCase();
  if (IMAGE_TYPES.has(type)) return type;
  return type === '' && /\.ico(\?|$)/i.test(url) ? 'image/x-icon' : null;
}

async function readIcon(fetchIcon: IconFetch, url: string): Promise<string | null> {
  const response = await fetchIcon(url, { signal: AbortSignal.timeout(FETCH_TIMEOUT_MS) });
  const type = typeOf(response.headers.get('content-type'), url);
  if (!response.ok || type === null) return null;
  if (Number(response.headers.get('content-length') ?? 0) > ICON_BYTES_MAX) return null;
  const bytes = Buffer.from(await response.arrayBuffer());
  if (bytes.length === 0 || bytes.length > ICON_BYTES_MAX) return null;
  const icon = `data:${type};base64,${bytes.toString('base64')}`;
  return icon.length > SITE_ICON_CHARS_MAX ? null : icon;
}

export async function fetchSiteIcon(
  fetchIcon: IconFetch,
  urls: readonly string[],
): Promise<string | null> {
  for (const url of urls) {
    const icon = await readIcon(fetchIcon, url).catch(() => null);
    if (icon) return icon;
  }
  return null;
}

const watched = new WeakSet<WebContents>();

export interface IconWatch {
  blockedPorts(): ReadonlySet<number>;
  found(origin: string, icon: string): void;
}

export function watchSiteIcon(contents: WebContents | null | undefined, watch: IconWatch): void {
  if (!contents || contents.isDestroyed() || watched.has(contents)) return;
  watched.add(contents);
  contents.on('page-favicon-updated', (_event, urls) => {
    const origin = browserOrigin(contents.getURL());
    const candidates = iconCandidates(urls, watch.blockedPorts());
    if (!origin || origin === 'file://' || candidates.length === 0) return;
    const fetchIcon: IconFetch = (input, init) => contents.session.fetch(input, init);
    void fetchSiteIcon(fetchIcon, candidates).then((icon) => {
      if (icon) watch.found(origin, icon);
    });
  });
}
