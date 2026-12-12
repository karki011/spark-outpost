import { lookup as dnsLookup, type LookupAddress } from 'node:dns';
import { BlockList, isIP } from 'node:net';
import { AGENT_CALLBACK_URL_MAX } from '@spark-outpost/contracts';

export class CallbackAddressError extends Error {}

const BLOCKED_SUFFIXES = ['.localhost', '.local', '.internal', '.home.arpa', '.lan'];

const blocked = new BlockList();
for (const [network, prefix] of [
  ['0.0.0.0', 8],
  ['10.0.0.0', 8],
  ['100.64.0.0', 10],
  ['127.0.0.0', 8],
  ['169.254.0.0', 16],
  ['172.16.0.0', 12],
  ['192.0.0.0', 24],
  ['192.168.0.0', 16],
  ['198.18.0.0', 15],
  ['224.0.0.0', 3],
] as const) {
  blocked.addSubnet(network, prefix, 'ipv4');
}
for (const [network, prefix] of [
  ['::', 127],
  ['fc00::', 7],
  ['fe80::', 10],
  ['ff00::', 8],
] as const) {
  blocked.addSubnet(network, prefix, 'ipv6');
}

export function blockedAddress(address: string): boolean {
  const family = isIP(address);
  if (family === 0) return true;
  if (family === 4) return blocked.check(address, 'ipv4');
  const lower = address.toLowerCase();
  if (lower.startsWith('::ffff:') || lower.startsWith('64:ff9b:')) return true;
  return blocked.check(address, 'ipv6');
}

function bareHost(hostname: string): string {
  return hostname.replace(/^\[|\]$/g, '').toLowerCase();
}

export function callbackUrlOf(value: string, ownHost: string | null): URL {
  if (value.length > AGENT_CALLBACK_URL_MAX) {
    throw new CallbackAddressError('The callback address is too long.');
  }
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    throw new CallbackAddressError('The callback address is not a URL.');
  }
  if (url.protocol !== 'https:') throw new CallbackAddressError('Use an https callback address.');
  if (url.username || url.password) {
    throw new CallbackAddressError('A callback address can’t carry a login.');
  }
  if (url.port && url.port !== '443') {
    throw new CallbackAddressError('A callback address can’t name a port.');
  }
  const host = bareHost(url.hostname);
  if (isIP(host) !== 0) {
    throw new CallbackAddressError('Use a host name, not an IP address, for the callback.');
  }
  const local = host === 'localhost' || !host.includes('.');
  if (local || BLOCKED_SUFFIXES.some((suffix) => host.endsWith(suffix))) {
    throw new CallbackAddressError('A callback address must be on the public internet.');
  }
  if (ownHost && host === bareHost(ownHost.split(':')[0] ?? '')) {
    throw new CallbackAddressError('A callback address can’t be this Spark.');
  }
  url.hash = '';
  return url;
}

type LookupCallback = (
  error: NodeJS.ErrnoException | null,
  address: string | LookupAddress[],
  family?: number,
) => void;

export function publicOnlyLookup(
  hostname: string,
  options: { all?: boolean },
  callback: LookupCallback,
): void {
  dnsLookup(hostname, { all: true }, (error, addresses) => {
    if (error) {
      callback(error, []);
      return;
    }
    if (addresses.length === 0 || addresses.some((entry) => blockedAddress(entry.address))) {
      const refused: NodeJS.ErrnoException = new Error('The callback host is not public.');
      refused.code = 'ECALLBACKBLOCKED';
      callback(refused, []);
      return;
    }
    if (options.all) {
      callback(null, addresses);
      return;
    }
    const first = addresses[0]!;
    callback(null, first.address, first.family);
  });
}
