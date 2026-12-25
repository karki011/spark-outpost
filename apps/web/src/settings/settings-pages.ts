import { ABOUT_ME_LABEL } from '../memory/about-me/about-me-words.ts';
import { HISTORY_LABEL } from '../memory/history/history-words.ts';
import type { SettingsSection } from './section-ids.ts';
import type { SearchableSection } from './settings-search.ts';

export type SearchTarget = SettingsSection | 'memory';

export const MEMORY_SEARCH: SearchableSection<SearchTarget> = {
  id: 'memory',
  label: 'Memory',
  groupLabel: 'More',
  rows: [ABOUT_ME_LABEL, HISTORY_LABEL],
};
