import type { AcpRegistryEntry, RegistryIcon } from '@spark-outpost/contracts';

const ICON_MAX_BYTES = 256 * 1024;
const ICON_TIMEOUT_MS = 10_000;
const ICONS_KEPT = 200;
const SVG_HEAD_BYTES = 4096;
const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

export type RegistryIcons = (entry: Pick<AcpRegistryEntry, 'icon'>) => Promise<RegistryIcon | null>;

function iconAddress(icon: string | undefined, registryUrl: string): string | null {
  if (!icon || !URL.canParse(icon)) return null;
  const url = new URL(icon);
  const plain = url.username === '' && url.password === '';
  return plain && url.origin === new URL(registryUrl).origin ? url.href : null;
}

async function boundedBytes(response: Response): Promise<Buffer | null> {
  const chunks: Uint8Array[] = [];
  let size = 0;
  if (!response.body) return null;
  const reader = response.body.getReader();
  for (;;) {
    const { done, value } = await reader.read();
    if (done) return Buffer.concat(chunks);
    size += value.byteLength;
    if (size > ICON_MAX_BYTES) {
      await reader.cancel();
      return null;
    }
    chunks.push(value);
  }
}

function iconType(bytes: Buffer): RegistryIcon['type'] | null {
  if (bytes.subarray(0, PNG_SIGNATURE.length).equals(PNG_SIGNATURE)) return 'image/png';
  return bytes.toString('utf8', 0, SVG_HEAD_BYTES).includes('<svg') ? 'image/svg+xml' : null;
}

async function fetchIcon(fetchImpl: typeof fetch, address: string): Promise<RegistryIcon | null> {
  const response = await fetchImpl(address, {
    redirect: 'error',
    signal: AbortSignal.timeout(ICON_TIMEOUT_MS),
    headers: { accept: 'image/svg+xml, image/png' },
  });
  if (!response.ok) {
    await response.body?.cancel();
    return null;
  }
  const bytes = await boundedBytes(response);
  const type = bytes && iconType(bytes);
  return type ? { type, data: bytes.toString('base64') } : null;
}

export function registryIcons(fetchImpl: typeof fetch, registryUrl: string): RegistryIcons {
  const kept = new Map<string, Promise<RegistryIcon | null>>();
  return (entry) => {
    const address = iconAddress(entry.icon, registryUrl);
    if (!address) return Promise.resolve(null);
    const known = kept.get(address);
    if (known) return known;
    const loading = fetchIcon(fetchImpl, address)
      .catch(() => null)
      .then((icon) => {
        if (!icon) kept.delete(address);
        return icon;
      });
    if (kept.size >= ICONS_KEPT) kept.delete(kept.keys().next().value!);
    kept.set(address, loading);
    return loading;
  };
}
