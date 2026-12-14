import './home-strip.css';
import { useState } from 'react';
import {
  assistantSpeaker,
  type AssistantIdentity,
  type TeammateView,
} from '@spark-outpost/contracts';
import { BlobScout } from '../brand/BlobScout.tsx';
import { stateLine } from '../sparks-page/spark-live-model.ts';
import { TeammateFace } from '../teammates/TeammateFace.tsx';
import { PlusIcon } from '../ui/icons.tsx';
import { StatusMark } from '../ui/status-marks.tsx';
import { STATE_MARKS, stripOf } from './strip-model.ts';

interface HomeStripProps {
  identity: AssistantIdentity;
  sparks: readonly TeammateView[];
  now: number;
  loading: boolean;
  onOpenSpark: (sparkId: string) => void;
  onNewSpark: (() => void) | null;
}

function AssistantChip({ identity }: { identity: AssistantIdentity }) {
  return (
    <span className="hstrip-chip current" aria-current="page">
      {identity.face ? <TeammateFace face={identity.face} size={32} /> : <BlobScout size={32} />}
      <span className="hstrip-who">
        <b>{assistantSpeaker(identity)}</b>
        <small>Your assistant</small>
      </span>
    </span>
  );
}

function SparkChip({ spark, onOpen }: { spark: TeammateView; onOpen: () => void }) {
  const state = stateLine(spark);
  return (
    <button
      type="button"
      className="hstrip-chip"
      aria-label={`${spark.name}: ${state}. Open ${spark.name}’s page`}
      onClick={onOpen}
    >
      <TeammateFace face={spark.face} size={32} state={spark.state} />
      <span className="hstrip-who">
        <b>{spark.name}</b>
        <small className="hstrip-state">
          <StatusMark kind={STATE_MARKS[spark.state]} />
          {state}
        </small>
      </span>
    </button>
  );
}

export function HomeStrip(props: HomeStripProps) {
  const { identity, sparks, now, onOpenSpark, onNewSpark } = props;
  const [showAll, setShowAll] = useState(false);
  const strip = stripOf(sparks, now, showAll);
  return (
    <nav className="hstrip" aria-label="Your assistant and Sparks" aria-busy={props.loading}>
      <AssistantChip identity={identity} />
      {strip.groups.map((group) => (
        <ul key={group.key} className="hstrip-group" aria-label={group.label ?? 'Sparks'}>
          {group.label && (
            <li className="hstrip-label" aria-hidden="true">
              {group.label}
            </li>
          )}
          {group.sparks.map((spark) => (
            <li key={spark.id}>
              <SparkChip spark={spark} onOpen={() => onOpenSpark(spark.id)} />
            </li>
          ))}
        </ul>
      ))}
      {strip.folded > 0 && (
        <button type="button" className="btn ghost xs" onClick={() => setShowAll(true)}>
          {strip.folded} more
        </button>
      )}
      {onNewSpark && (
        <button type="button" className="btn ghost xs" onClick={onNewSpark}>
          <PlusIcon /> New Spark
        </button>
      )}
    </nav>
  );
}
