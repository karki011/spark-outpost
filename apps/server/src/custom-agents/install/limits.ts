export interface InstallLimits {
  maxDownloadBytes: number;
  maxUnpackedBytes: number;
  maxEntries: number;
  maxRedirects: number;
  stallMs: number;
  unpackMs: number;
}

const MIB = 1024 * 1024;

const DEFAULT_LIMITS: InstallLimits = {
  maxDownloadBytes: 600 * MIB,
  maxUnpackedBytes: 2048 * MIB,
  maxEntries: 50_000,
  maxRedirects: 5,
  stallMs: 30_000,
  unpackMs: 10 * 60_000,
};

export function installLimits(change: Partial<InstallLimits> = {}): InstallLimits {
  return { ...DEFAULT_LIMITS, ...change };
}

export function sizeWords(bytes: number): string {
  if (bytes >= 1024 * MIB) return `${Number((bytes / (1024 * MIB)).toFixed(1))} GB`;
  if (bytes >= MIB) return `${Math.round(bytes / MIB)} MB`;
  return `${bytes} bytes`;
}
