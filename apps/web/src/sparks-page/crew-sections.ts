import { useCallback, useState } from 'react';
import { sectionKey } from '@spark-outpost/contracts';

export const NO_SECTION_KEY = '';
const COLLAPSED_KEY = 'spark-outpost.crew.collapsed-sections';

export interface SparkGroup<T> {
  key: string;
  label: string | null;
  sparks: T[];
}

interface Sectioned {
  section: string | null;
}

export function groupBySection<T extends Sectioned>(sparks: readonly T[]): SparkGroup<T>[] {
  const named = new Map<string, SparkGroup<T> & { label: string }>();
  const rest: T[] = [];
  for (const spark of sparks) {
    const label = spark.section?.trim();
    if (!label) {
      rest.push(spark);
      continue;
    }
    const key = sectionKey(label);
    const group = named.get(key) ?? { key, label, sparks: [] };
    group.sparks.push(spark);
    named.set(key, group);
  }
  if (named.size === 0) return [{ key: NO_SECTION_KEY, label: null, sparks: rest }];
  const groups: SparkGroup<T>[] = [...named.values()].sort((a, b) =>
    a.label.localeCompare(b.label, undefined, { sensitivity: 'base' }),
  );
  if (rest.length > 0) groups.push({ key: NO_SECTION_KEY, label: 'No section', sparks: rest });
  return groups;
}

export function sectionNames(sparks: readonly Sectioned[]): string[] {
  return groupBySection(sparks).flatMap((group) =>
    group.key === NO_SECTION_KEY || group.label === null ? [] : [group.label],
  );
}

function savedCollapsed(): string[] {
  try {
    const saved: unknown = JSON.parse(localStorage.getItem(COLLAPSED_KEY) ?? '[]');
    return Array.isArray(saved) ? saved.filter((key) => typeof key === 'string') : [];
  } catch {
    return [];
  }
}

export function useCollapsedSections() {
  const [collapsed, setCollapsed] = useState(savedCollapsed);
  const toggle = useCallback((key: string) => {
    setCollapsed((current) => {
      const next = current.includes(key)
        ? current.filter((entry) => entry !== key)
        : [...current, key];
      try {
        localStorage.setItem(COLLAPSED_KEY, JSON.stringify(next));
      } catch {
        return next;
      }
      return next;
    });
  }, []);
  return [collapsed, toggle] as const;
}
