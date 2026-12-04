import { readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { z } from 'zod';
import { browserProfileSchema, type BrowserProfile } from '@spark-outpost/contracts';

const FILE_NAME = 'browser-icons.json';
const SITES_MAX = 400;
export const SITE_ICON_CHARS_MAX = 280_000;

const iconSchema = z.string().startsWith('data:image/').max(SITE_ICON_CHARS_MAX);
const savedSchema = z.partialRecord(browserProfileSchema, z.record(z.string(), iconSchema));

export interface SiteIcons {
  get(profile: BrowserProfile, origins: readonly string[]): Record<string, string>;
  set(profile: BrowserProfile, origin: string, icon: string): boolean;
  clear(profile: BrowserProfile): void;
}

type Kept = Record<BrowserProfile, Map<string, string>>;

function json(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

function parse(text: string): Kept {
  const saved = savedSchema.safeParse(json(text)).data ?? {};
  return {
    work: new Map(Object.entries(saved.work ?? {})),
    personal: new Map(Object.entries(saved.personal ?? {})),
  };
}

export function siteIcons(kept: Kept, changed: (kept: Kept) => void): SiteIcons {
  return {
    get(profile, origins) {
      const found: Record<string, string> = {};
      for (const origin of origins) {
        const icon = kept[profile].get(origin);
        if (icon !== undefined) found[origin] = icon;
      }
      return found;
    },
    set(profile, origin, icon) {
      const icons = kept[profile];
      if (!iconSchema.safeParse(icon).success || icons.get(origin) === icon) return false;
      icons.delete(origin);
      icons.set(origin, icon);
      while (icons.size > SITES_MAX) icons.delete(icons.keys().next().value!);
      changed(kept);
      return true;
    },
    clear(profile) {
      if (kept[profile].size === 0) return;
      kept[profile].clear();
      changed(kept);
    },
  };
}

export async function loadSiteIcons(
  userData: string,
  log: (line: string) => void,
): Promise<SiteIcons> {
  const file = path.join(userData, FILE_NAME);
  let saving = Promise.resolve();
  return siteIcons(parse(await readFile(file, 'utf8').catch(() => '{}')), (kept) => {
    const text = JSON.stringify({
      work: Object.fromEntries(kept.work),
      personal: Object.fromEntries(kept.personal),
    });
    saving = saving
      .then(() => writeFile(file, text, { mode: 0o600 }))
      .catch((error: Error) => log(`Could not save site icons: ${error.message}`));
  });
}
