import './camp-briefings.css';
import '../suggested/suggested.css';
import { useEffect, useId, useRef, useState, type RefObject } from 'react';
import type { CampMemoryList } from '@spark-outpost/contracts';
import { countLabel } from '../../ui/count-label.ts';
import { AskIcon } from '../../ui/icons.tsx';
import { findCommandOf } from '../../ui/find-keys.ts';
import { QueryWait } from '../../ui/loading/QueryWait.tsx';
import { Skeleton } from '../../ui/loading/Skeleton.tsx';
import { showCampBriefing } from '../memory-route.ts';
import { previewText } from './briefing-words.ts';
import { useCampList } from './use-camp-briefing.ts';

const SHOWN = 4;

function useFindShortcut(field: RefObject<HTMLInputElement | null>): void {
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (!field.current || findCommandOf(event) !== 'find') return;
      if (event.defaultPrevented || document.querySelector('[aria-modal="true"]')) return;
      event.preventDefault();
      field.current.focus();
      field.current.select();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [field]);
}

function cardLabel({ name, lines, suggested }: CampMemoryList['camps'][number]): string {
  const written = lines === 0 ? 'nothing written yet' : countLabel(lines, 'line');
  const waiting = suggested > 0 ? `, ${countLabel(suggested, 'suggestion')} waiting` : '';
  return `${name}, ${written}${waiting}`;
}

export function CampBriefings() {
  const heading = useId();
  const [find, setFind] = useState('');
  const [all, setAll] = useState(false);
  const field = useRef<HTMLInputElement>(null);
  const cards = useRef<HTMLDivElement>(null);
  const list = useCampList();
  const camps = list.data?.camps ?? [];
  const many = camps.length > SHOWN;
  const waiting = camps.filter((camp) => camp.suggested > 0).length;
  const wanted = find.trim().toLowerCase();
  const found = camps.filter(({ name }) => name.toLowerCase().includes(wanted));
  const shown = wanted || all ? found : found.slice(0, SHOWN);
  useFindShortcut(field);
  return (
    <section className="cbs" aria-labelledby={heading}>
      <h2 id={heading} className="mem-title">
        Camp briefings
      </h2>
      <p className="cbs-note">What agents are told in one camp, and nowhere else.</p>
      <QueryWait query={list} what="camps">
        <Skeleton label="Loading camps" rows={2} />
      </QueryWait>
      {list.data?.camps.length === 0 && (
        <p className="cbs-note">Add a camp to write its briefing.</p>
      )}
      {waiting > 0 && (
        <p className="ms-waiting" role="status">
          <AskIcon />
          <span>
            Agents suggested sentences in {countLabel(waiting, 'camp')}. Those camps come first.
          </span>
        </p>
      )}
      {(many || find !== '') && (
        <div className="mem-find">
          <input
            ref={field}
            type="search"
            className="inp"
            aria-label="Find a camp"
            placeholder="Find a camp"
            value={find}
            onChange={(event) => setFind(event.target.value)}
          />
          <span className="cbs-note" role="status">
            {shown.length} of {camps.length} camps
          </span>
        </div>
      )}
      <div ref={cards} className="cbs-cards" tabIndex={-1}>
        {shown.map((camp) => (
          <button
            key={camp.id}
            type="button"
            className="cbs-card"
            aria-label={cardLabel(camp)}
            onClick={() => showCampBriefing(camp.id)}
          >
            <b>{camp.name}</b>
            {camp.suggested > 0 && (
              <span className="cbs-waiting">
                <AskIcon /> {countLabel(camp.suggested, 'suggestion')} waiting
              </span>
            )}
            <span data-empty={camp.lines === 0 || undefined}>
              {camp.lines === 0 ? 'Nothing written yet' : previewText(camp.preview)}
            </span>
          </button>
        ))}
      </div>
      {many && !wanted && !all && (
        <button
          type="button"
          className="btn sm cbs-all"
          onClick={() => {
            cards.current?.focus();
            setAll(true);
          }}
        >
          Show all {camps.length} camps
        </button>
      )}
    </section>
  );
}
