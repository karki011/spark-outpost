import { z } from 'zod';
import {
  REMOTE_DEVICE_NAME_MAX,
  remoteHostnameSchema,
  remoteReachSchema,
  type RemoteDeviceKind,
  type RemoteReach,
} from './remote.ts';
import { parseUrl } from './url.ts';
import type { AttentionList } from './attention-items.ts';

export const REMOTE_SPARK_NAME_MAX = 60;
export const REMOTE_SPARK_COOKIE_MAX = 512;
export const REMOTE_ACCESS_COOKIE = 'CF_Authorization';
export const REMOTE_ACCESS_COOKIE_MAX = 4096;
export const REMOTE_SPARK_PARTITION_PREFIX = 'spark-remote-';
export const REMOTE_SPARK_WATCH_MS = 60_000;
export const REMOTE_SPARK_NEEDS_YOU_MAX = 999;
export const REMOTE_SPARKS_MAX = 50;
export const REMOTE_SPARK_ICON_SIZE = 96;
export const REMOTE_SPARK_ICON_MAX_BYTES = 64 * 1024;
export const REMOTE_SPARK_ICON_TYPES = [
  'image/png',
  'image/jpeg',
  'image/webp',
  'image/gif',
] as const;
export const LOCAL_SPARK_ID = 'local';

const TAILSCALE_SUFFIX = '.ts.net';

export function reachOfHostname(hostname: string): RemoteReach {
  return hostname.toLowerCase().endsWith(TAILSCALE_SUFFIX) ? 'tailscale' : 'custom';
}

const ACCESS_SIGN_IN_SUFFIX = '.cloudflareaccess.com';
const ACCESS_TEAM = /^[a-z0-9-]+$/;

export function isAccessSignInUrl(value: string, hostname: string): boolean {
  if (reachOfHostname(hostname) !== 'custom') return false;
  const url = parseUrl(value);
  if (!url || url.protocol !== 'https:' || url.port !== '') return false;
  if (url.username !== '' || url.password !== '') return false;
  const host = url.hostname.toLowerCase();
  if (!host.endsWith(ACCESS_SIGN_IN_SUFFIX)) return false;
  return ACCESS_TEAM.test(host.slice(0, -ACCESS_SIGN_IN_SUFFIX.length));
}

export const REMOTE_DEVICE_KIND_LABELS: Record<RemoteDeviceKind, string> = {
  browser: 'Browser',
  spark: 'Spark Outpost',
};

const sparkName = z.string().trim().min(1).max(REMOTE_SPARK_NAME_MAX);
const pairingCode = z.string().regex(/^[0-9A-Za-z-]{1,40}$/);

export const remoteSparkPhaseSchema = z.enum(['signing-in', 'confirming']);
export type RemoteSparkPhase = z.infer<typeof remoteSparkPhaseSchema>;

export const remoteSparkStatusSchema = z.enum([
  'not-paired',
  'signing-in',
  'confirming',
  'checking',
  'online',
  'offline',
]);
export type RemoteSparkStatus = z.infer<typeof remoteSparkStatusSchema>;

export const REMOTE_SPARK_STATUS_LABELS: Record<RemoteSparkStatus, string> = {
  'not-paired': 'Not paired yet',
  'signing-in': 'Waiting for sign-in',
  confirming: 'Waiting for confirmation',
  checking: 'Checking',
  online: 'Online',
  offline: 'Offline',
};

const needsYou = z.number().int().min(0).max(REMOTE_SPARK_NEEDS_YOU_MAX);

export function remoteNeedsYou(list: AttentionList): number {
  const waiting = list.items.filter(
    (item) => item.blocking && !item.readAt && !item.setAsideAt && !item.dismissedAt,
  ).length;
  return Math.min(waiting, REMOTE_SPARK_NEEDS_YOU_MAX);
}

export const remoteSparkSchema = z.object({
  id: z.uuid(),
  name: z.string(),
  hostname: z.string(),
  reach: remoteReachSchema,
  paired: z.boolean(),
  status: remoteSparkStatusSchema,
  needsYou,
  icon: z.string().nullable(),
  createdAt: z.string(),
  lastOpenedAt: z.string().nullable(),
});
export type RemoteSpark = z.infer<typeof remoteSparkSchema>;

export const localSparkSchema = z.object({
  name: z.string().nullable(),
  defaultName: z.string(),
  icon: z.string().nullable(),
});
export type LocalSpark = z.infer<typeof localSparkSchema>;

export const remoteSparkListSchema = z.object({
  available: z.boolean(),
  local: localSparkSchema,
  sparks: z.array(remoteSparkSchema),
});
export type RemoteSparkList = z.infer<typeof remoteSparkListSchema>;

export const remoteSparkLinkEntrySchema = z.strictObject({
  id: z.uuid(),
  name: z.string(),
  hostname: remoteHostnameSchema,
  reach: remoteReachSchema,
  status: z.enum(['online', 'offline']).nullable(),
  needsYou,
});
export type RemoteSparkLinkEntry = z.infer<typeof remoteSparkLinkEntrySchema>;

export const remoteSparkLinksSchema = z.strictObject({
  local: z.strictObject({ name: z.string() }),
  sparks: z.array(remoteSparkLinkEntrySchema),
});
export type RemoteSparkLinks = z.infer<typeof remoteSparkLinksSchema>;

export const addRemoteSparkRequestSchema = z.object({
  address: z.string().trim().min(1).max(400),
  name: sparkName,
  trusted: z.boolean().optional(),
});
export type AddRemoteSparkRequest = z.infer<typeof addRemoteSparkRequestSchema>;

export const remoteSparkPlaceSchema = z.enum(['here', 'window']);
export type RemoteSparkPlace = z.infer<typeof remoteSparkPlaceSchema>;

export const openRemoteSparkRequestSchema = z.object({
  place: remoteSparkPlaceSchema.default('here'),
});
export type OpenRemoteSparkRequest = z.input<typeof openRemoteSparkRequestSchema>;

export const renameRemoteSparkRequestSchema = z.object({ name: sparkName });

export const renameLocalSparkRequestSchema = z.object({ name: sparkName.nullable() });
export type RenameLocalSparkRequest = z.infer<typeof renameLocalSparkRequestSchema>;

const ICON_BASE64_MAX = Math.ceil(REMOTE_SPARK_ICON_MAX_BYTES / 3) * 4;

export const setSparkIconRequestSchema = z.object({
  png: z
    .string()
    .min(1)
    .max(ICON_BASE64_MAX)
    .regex(/^[A-Za-z0-9+/]+={0,2}$/),
});
export type SetSparkIconRequest = z.infer<typeof setSparkIconRequestSchema>;

export function sparkIconPath(id: string, version: string): string {
  return `/api/remote-sparks/${id}/icon?v=${version}`;
}
export type RenameRemoteSparkRequest = z.infer<typeof renameRemoteSparkRequestSchema>;

export const SPARK_ADDRESS_PROBLEMS = {
  empty: 'Paste the other computer’s Remote control address or its pairing link.',
  scheme: 'The address must start with https://.',
  shape:
    'Use the address alone, like https://studio.example.ts.net, with no port, path or sign-in in it.',
  host: 'That is not an address Spark can reach. Use the address shown on the other computer’s Remote control page.',
  untrusted: 'This is not a Tailscale address. Confirm that you trust it before adding it.',
  own: 'That is this computer’s own address. Paste the address of the other computer.',
} as const;
export type SparkAddressProblem = keyof typeof SPARK_ADDRESS_PROBLEMS;

export type ParsedSparkAddress =
  | { ok: true; hostname: string; reach: RemoteReach; code: string | null }
  | { ok: false; problem: SparkAddressProblem };

function refused(problem: SparkAddressProblem): ParsedSparkAddress {
  return { ok: false, problem };
}

export function fragmentValue(hash: string, key: string): string | null {
  for (const part of hash.replace(/^#/, '').split('&')) {
    const [name, ...rest] = part.split('=');
    if (name !== key) continue;
    try {
      return decodeURIComponent(rest.join('=').replace(/\+/g, ' '));
    } catch {
      return null;
    }
  }
  return null;
}

export function parseSparkAddress(input: string, ownHostname: string | null): ParsedSparkAddress {
  const text = input.trim();
  if (text === '') return refused('empty');
  const hasScheme = /^[a-z][a-z0-9+.-]*:\/\//i.test(text);
  if (hasScheme && !/^https:\/\//i.test(text)) return refused('scheme');
  const url = parseUrl(hasScheme ? text : `https://${text}`);
  if (!url) return refused('shape');
  if (url.username !== '' || url.password !== '' || url.port !== '' || url.search !== '')
    return refused('shape');
  if (url.pathname !== '/' && url.pathname !== '') return refused('shape');
  const hostname = url.hostname.toLowerCase().replace(/\.$/, '');
  if (!remoteHostnameSchema.safeParse(hostname).success) return refused('host');
  const reach = reachOfHostname(hostname);
  if (ownHostname !== null && hostname === ownHostname.toLowerCase()) return refused('own');
  const code = pairingCode.safeParse(fragmentValue(url.hash, 'code'));
  return { ok: true, hostname, reach, code: code.success ? code.data : null };
}

export function sparkPairingEntry(
  hostname: string,
  deviceName: string,
  code: string | null,
): string {
  const params = [
    ...(code ? [['code', code]] : []),
    ['name', deviceName.slice(0, REMOTE_DEVICE_NAME_MAX)],
    ['kind', 'spark' satisfies RemoteDeviceKind],
  ].map(([key, value]) => `${key}=${encodeURIComponent(value!)}`);
  return `https://${hostname}/#${params.join('&')}`;
}

export function remoteSparkOrigin(hostname: string): string {
  return `https://${hostname}`;
}

export function remoteSparkPartition(id: string): string {
  return `${REMOTE_SPARK_PARTITION_PREFIX}${id}`;
}

export function remoteSparkWindowTitle(name: string, hostname: string): string {
  return `Remote control · ${name} · ${hostname}`;
}

const cookieValue = z.string().min(1).max(REMOTE_SPARK_COOKIE_MAX);
const accessValue = z.string().min(1).max(REMOTE_ACCESS_COOKIE_MAX).nullable().default(null);

export const remoteSparkBridgeToHostSchema = z.discriminatedUnion('kind', [
  z.object({
    kind: z.literal('remote-spark:open'),
    id: z.uuid(),
    name: sparkName,
    hostname: remoteHostnameSchema,
    deviceName: z.string().min(1).max(REMOTE_DEVICE_NAME_MAX),
    code: pairingCode.nullable(),
    cookie: cookieValue.nullable(),
    access: accessValue,
    place: remoteSparkPlaceSchema.default('here'),
    sparks: z
      .array(z.object({ id: z.uuid(), name: sparkName }))
      .max(REMOTE_SPARKS_MAX)
      .default([]),
  }),
  z.object({ kind: z.literal('remote-spark:close'), id: z.uuid() }),
  z.object({
    kind: z.literal('remote-spark:watch'),
    sparks: z
      .array(
        z.object({
          id: z.uuid(),
          hostname: remoteHostnameSchema,
          cookie: cookieValue,
          access: accessValue,
        }),
      )
      .max(REMOTE_SPARKS_MAX),
  }),
]);
export type RemoteSparkBridgeToHost = z.infer<typeof remoteSparkBridgeToHostSchema>;

export const remoteSparkBridgeFromHostSchema = z.discriminatedUnion('kind', [
  z.object({
    kind: z.literal('remote-spark:cookie'),
    id: z.uuid(),
    hostname: remoteHostnameSchema,
    value: cookieValue,
  }),
  z.object({
    kind: z.literal('remote-spark:access'),
    id: z.uuid(),
    hostname: remoteHostnameSchema,
    value: accessValue,
  }),
  z.object({ kind: z.literal('remote-spark:signed-out'), id: z.uuid() }),
  z.object({ kind: z.literal('remote-spark:switch'), id: z.uuid() }),
  z.object({
    kind: z.literal('remote-spark:phase'),
    id: z.uuid(),
    phase: remoteSparkPhaseSchema.nullable(),
  }),
  z.object({
    kind: z.literal('remote-spark:status'),
    id: z.uuid(),
    status: z.enum(['online', 'offline']),
    needsYou,
  }),
]);
export type RemoteSparkBridgeFromHost = z.infer<typeof remoteSparkBridgeFromHostSchema>;
