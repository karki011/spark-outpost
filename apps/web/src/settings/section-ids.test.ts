import { describe, expect, it } from 'vitest';
import {
  SETTINGS_PAGE_IDS,
  SETTINGS_PART_PAGES,
  pageOf,
  partOf,
  sectionAvailable,
  type SettingsPart,
} from './section-ids.ts';
import { SETTINGS_SECTIONS, partsOf } from './settings-sections.tsx';
import { rememberRemoteClient } from '../app/connection/remote-hint.ts';

const integrations = SETTINGS_SECTIONS.find((section) => section.id === 'integrations')!;

describe('settings section ids', () => {
  it('lists every settings page in the order the dialog shows them', () => {
    expect(SETTINGS_SECTIONS.map((section) => section.id)).toEqual([...SETTINGS_PAGE_IDS]);
  });

  it('keeps each old section id as a part of the page that now holds it', () => {
    for (const [part, page] of Object.entries(SETTINGS_PART_PAGES)) {
      const entry = SETTINGS_SECTIONS.find((section) => section.id === page);
      const parts = entry && 'parts' in entry ? entry.parts.map((candidate) => candidate.id) : [];
      expect(parts, part).toContain(part);
      expect(pageOf(part as SettingsPart)).toBe(page);
      expect(partOf(part as SettingsPart)).toBe(part);
    }
    expect(pageOf('chats')).toBe('chats');
    expect(partOf('chats')).toBeNull();
  });
});

it('keeps all pre-redesign destinations and routes every nested section to its owner', () => {
  const legacy = [
    'spark',
    'assistant',
    'voice',
    'notifications',
    'ai',
    'usage',
    'projects',
    'chats',
    'pulls',
    'rules',
    'tools',
    'hosted',
    'browser',
    'mac',
    'health',
    'about',
    'look',
    'lock',
    'models',
    'mcp',
    'updates',
    'help',
    'reset',
  ];
  const routes = new Set<string>(SETTINGS_PAGE_IDS);
  for (const page of SETTINGS_SECTIONS) {
    if (!('parts' in page)) continue;
    for (const part of page.parts) {
      expect(pageOf(part.id)).toBe(page.id);
      routes.add(part.id);
    }
  }
  for (const id of legacy) expect(routes.has(id), id).toBe(true);
});

it('offers the GitHub part only on a paired device, where there is no GitHub page', () => {
  rememberRemoteClient(false);
  expect(sectionAvailable('pulls')).toBe(false);
  expect(partsOf(integrations).map((part) => part.id)).not.toContain('pulls');
  rememberRemoteClient(true);
  expect(sectionAvailable('pulls')).toBe(true);
  expect(partsOf(integrations).map((part) => part.id)).toContain('pulls');
  rememberRemoteClient(false);
});
