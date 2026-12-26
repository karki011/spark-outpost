import { useId, useState } from 'react';
import { SuggestedSentence, suggestedId } from './SuggestedSentence.tsx';
import { useAboutMeSuggested } from './use-suggested.ts';

function ended(text: string): string {
  return /[.!?:;]$/.test(text) ? text : `${text}.`;
}

export function AboutMeSuggested({ onDecided }: { onDecided: () => void }) {
  const labelId = useId();
  const [selected, setSelected] = useState<string | null>(null);
  const [said, setSaid] = useState('');
  const suggested = useAboutMeSuggested().data ?? [];
  const decided = (words: string, lineId: string) => {
    const index = suggested.findIndex((line) => line.id === lineId);
    const next = suggested[index + 1] ?? suggested[index - 1];
    setSelected(null);
    setSaid(words);
    if (!next) onDecided();
    else requestAnimationFrame(() => document.getElementById(suggestedId(next.id))?.focus());
  };
  return (
    <>
      {suggested.length > 0 && (
        <div className="ms-about" role="group" aria-labelledby={labelId}>
          <b id={labelId}>Suggested by agents:</b>{' '}
          {suggested.map((line) => (
            <SuggestedSentence
              key={line.id}
              campId={null}
              line={line}
              text={ended(line.text)}
              selected={selected === line.id}
              onSelect={(on) => setSelected(on ? line.id : null)}
              onKept={() => decided('Kept', line.id)}
              onDismissed={() => decided('Dismissed', line.id)}
            />
          ))}
        </div>
      )}
      {said && (
        <p className="sr-only" role="status">
          {said}
        </p>
      )}
    </>
  );
}
