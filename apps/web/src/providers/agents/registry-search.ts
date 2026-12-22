import type { RegistryAgent } from '@spark-outpost/contracts';

type Searchable = Pick<RegistryAgent, 'name' | 'maker' | 'description'>;

function plain(text: string): string {
  return text.normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase();
}

export function searchRegistry<T extends Searchable>(agents: readonly T[], query: string): T[] {
  const words = plain(query).split(/\s+/).filter(Boolean);
  if (words.length === 0) return [...agents];
  return agents.filter((agent) => {
    const text = plain([agent.name, agent.maker, agent.description].filter(Boolean).join(' '));
    return words.every((word) => text.includes(word));
  });
}
