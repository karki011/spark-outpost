import { useId, type ReactNode } from 'react';
import type { TeammateView } from '@spark-outpost/contracts';
import { ChevronIcon } from '../ui/icons.tsx';
import { groupBySection, useCollapsedSections } from './crew-sections.ts';
import { SparkCard } from './SparkCard.tsx';

interface CrewSectionsProps {
  sparks: readonly TeammateView[];
  skills: ReadonlyMap<string, number | undefined>;
  onOpen: (sparkId: string) => void;
}

interface SectionProps {
  label: string;
  count: number;
  collapsed: boolean;
  onToggle: () => void;
  children: ReactNode;
}

function Section({ label, count, collapsed, onToggle, children }: SectionProps) {
  const listId = useId();
  return (
    <section className="spk-section" data-open={!collapsed || undefined}>
      <h3 className="spk-section-head">
        <button
          type="button"
          className="btn ghost xs spk-section-toggle"
          aria-expanded={!collapsed}
          aria-controls={listId}
          onClick={onToggle}
        >
          <ChevronIcon />
          <span className="spk-section-name">{label}</span>
          <span className="spk-section-count">{count}</span>
        </button>
      </h3>
      <ul id={listId} aria-label={`Sparks in ${label}`} hidden={collapsed}>
        {children}
      </ul>
    </section>
  );
}

export function CrewSections({ sparks, skills, onOpen }: CrewSectionsProps) {
  const [collapsed, toggle] = useCollapsedSections();
  return groupBySection(sparks).map((group) => {
    const cards = group.sparks.map((spark) => (
      <SparkCard
        key={spark.id}
        spark={spark}
        skills={skills.get(spark.id)}
        onOpen={() => onOpen(spark.id)}
      />
    ));
    if (group.label === null) {
      return (
        <ul key={group.key} aria-label="Your Sparks">
          {cards}
        </ul>
      );
    }
    return (
      <Section
        key={group.key}
        label={group.label}
        count={group.sparks.length}
        collapsed={collapsed.includes(group.key)}
        onToggle={() => toggle(group.key)}
      >
        {cards}
      </Section>
    );
  });
}
