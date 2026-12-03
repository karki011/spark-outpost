import { z } from 'zod';
import { googleSignInFlowSchema } from './calendar-google.ts';
import { remoteHostnameSchema } from './remote.ts';
import { parseUrl } from './url.ts';

export const HOSTED_SPARKS_MAX = 20;
export const HOSTED_SPARK_NAME_MAX = 60;

export const hostedSparkStatusSchema = z.enum(['new', 'connected', 'signed-out', 'unreachable']);
export type HostedSparkStatus = z.infer<typeof hostedSparkStatusSchema>;

export const HOSTED_SPARK_STATUS_WORDS: Record<HostedSparkStatus, string> = {
  new: 'Not signed in yet',
  connected: 'Connected',
  'signed-out': 'Signed out',
  unreachable: 'Can’t be reached',
};

export const hostedSparkSchema = z.object({
  id: z.uuid(),
  name: z.string(),
  origin: z.string(),
  email: z.string().nullable(),
  role: z.enum(['admin', 'member']).nullable(),
  status: hostedSparkStatusSchema,
  statusMessage: z.string().nullable(),
  checkedAt: z.string().nullable(),
  signIn: googleSignInFlowSchema,
});
export type HostedSpark = z.infer<typeof hostedSparkSchema>;

export const hostedSparkListSchema = z.object({
  connections: z.array(hostedSparkSchema),
});
export type HostedSparkList = z.infer<typeof hostedSparkListSchema>;

export const addHostedSparkRequestSchema = z.strictObject({
  address: z.string().trim().min(1).max(300),
});
export type AddHostedSparkRequest = z.infer<typeof addHostedSparkRequestSchema>;

export const hostedSparkSignOutSchema = z.object({
  spark: hostedSparkSchema.nullable(),
  message: z.string().nullable(),
});
export type HostedSparkSignOut = z.infer<typeof hostedSparkSignOutSchema>;

export type HostedAddressProblem = 'empty' | 'scheme' | 'shape' | 'host' | 'own';

export const HOSTED_ADDRESS_PROBLEMS: Record<HostedAddressProblem, string> = {
  empty: 'Type the address of the hosted Spark.',
  scheme: 'Use an https address.',
  shape: 'Use just the address, with no login, path or query.',
  host: 'Use a name like spark.example.com, not an IP address.',
  own: 'That is this computer’s own Spark.',
};

export type ParsedHostedAddress =
  { ok: true; origin: string; hostname: string } | { ok: false; problem: HostedAddressProblem };

const LOOPBACK_NAMES = new Set(['localhost', '127.0.0.1']);

function refused(problem: HostedAddressProblem): ParsedHostedAddress {
  return { ok: false, problem };
}

export function parseHostedAddress(
  input: string,
  options: { ownHostname: string | null; allowLoopback: boolean },
): ParsedHostedAddress {
  const text = input.trim();
  if (text === '') return refused('empty');
  const hasScheme = /^[a-z][a-z0-9+.-]*:\/\//i.test(text);
  const url = parseUrl(hasScheme ? text : `https://${text}`);
  if (!url) return refused('shape');
  const loopbackHttp =
    options.allowLoopback && url.protocol === 'http:' && LOOPBACK_NAMES.has(url.hostname);
  if (url.protocol !== 'https:' && !loopbackHttp) return refused('scheme');
  if (url.username !== '' || url.password !== '' || url.search !== '' || url.hash !== '') {
    return refused('shape');
  }
  if (url.pathname !== '/' && url.pathname !== '') return refused('shape');
  if (url.port !== '' && !loopbackHttp) return refused('shape');
  const hostname = url.hostname.toLowerCase().replace(/\.$/, '');
  if (!loopbackHttp && !remoteHostnameSchema.safeParse(hostname).success) return refused('host');
  if (options.ownHostname !== null && hostname === options.ownHostname.toLowerCase()) {
    return refused('own');
  }
  return { ok: true, origin: url.origin, hostname };
}

export function repositoryKey(remote: string): string | null {
  const text = remote.trim();
  const scp = /^[A-Za-z0-9._-]+@([A-Za-z0-9.-]+):(.+)$/.exec(text);
  let host: string;
  let path: string;
  if (scp) {
    host = scp[1]!;
    path = scp[2]!;
  } else {
    const url = parseUrl(text);
    if (!url || !['https:', 'http:', 'ssh:', 'git:'].includes(url.protocol)) return null;
    host = url.hostname;
    path = url.pathname;
  }
  const cleaned = path
    .replace(/^\/+/, '')
    .replace(/\/+$/, '')
    .replace(/\.git$/i, '');
  if (!host || !cleaned) return null;
  return `${host.toLowerCase()}/${cleaned.toLowerCase()}`;
}
