import { ANALYTICS } from './analytics-pairs.ts';
import { AGENT_TV, DIFF, OFFLINE } from './content-pairs.ts';
import {
  ACCENT,
  CHAT_TICKS,
  CHIPS,
  COMPANION,
  DROP_TARGET,
  FORMS,
  HOME,
  PROVIDERS,
  SIDEBAR_BLOBS,
  STATUS,
} from './interface-pairs.ts';
import { COMMANDS } from './command-pairs.ts';
import { ISLAND_PAIRS } from './island-pairs.ts';
import { MAP } from './map-pairs.ts';
import { PHONE } from './phone-pairs.ts';
import { PULL_REQUESTS } from './pull-request-pairs.ts';
import { COMMAND_CLOCK } from './command-clock-pairs.ts';
import { SIDEBAR_CARDS } from './sidebar-card-pairs.ts';
import { CACHE_BADGE, CACHE_BADGE_HUES } from './cache-badge-pairs.ts';
import { CALENDAR_SELECTION } from './calendar-selection-pairs.ts';
import { TICKETS } from './ticket-pairs.ts';
import { surfaceText, type HuePair, type Pair, type PairKind } from './pair-types.ts';

export type { HuePair, Pair, PairKind };

export const THRESHOLDS: Record<PairKind, number> = {
  text: 4.5,
  large: 3,
  ui: 3,
  focus: 3,
  disabled: 0,
  decorative: 0,
};

export const ALLOWLIST: Record<string, string> = {
  'disabled.button-label':
    'WCAG 1.4.3 exempts inactive components; disabled buttons also carry the disabled attribute and a not-allowed cursor.',
  'disabled.button-ghost':
    'WCAG 1.4.3 exempts inactive components; disabled buttons also carry the disabled attribute and a not-allowed cursor.',
  'offline.zz':
    'Decorative sleeping "z" glyphs on the offline mascot (aria-hidden); WCAG 1.4.3 exempts pure decoration.',
  'provider.cost-tier-shade':
    "Lighter shades mark cheaper model tiers in the cost bar; every slice is named with its cost in the legend beside it and in the bar's aria-label, so the shade is redundant.",
};

export const PAIRS: Pair[] = [
  ...surfaceText(),
  ...ACCENT,
  ...STATUS,
  ...FORMS,
  ...CHIPS,
  ...CHAT_TICKS,
  ...DROP_TARGET,
  ...SIDEBAR_BLOBS,
  ...SIDEBAR_CARDS,
  ...PROVIDERS,
  ...HOME,
  ...COMPANION,
  ...ANALYTICS,
  ...DIFF,
  ...OFFLINE,
  ...AGENT_TV,
  ...MAP,
  ...ISLAND_PAIRS,
  ...TICKETS,
  ...PHONE,
  ...PULL_REQUESTS,
  ...COMMANDS,
  ...COMMAND_CLOCK,
  ...CALENDAR_SELECTION,
  ...CACHE_BADGE,
];

export const HUE_PAIRS: HuePair[] = [
  {
    id: 'diff.add-vs-remove',
    label: 'added vs removed hue',
    first: 'var(--success)',
    second: 'var(--danger)',
    minDegrees: 60,
  },
  ...CACHE_BADGE_HUES,
];
