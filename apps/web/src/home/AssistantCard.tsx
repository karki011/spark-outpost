import './home-side.css';
import {
  assistantSpeaker,
  providerName,
  type AssistantSettingsView,
} from '@spark-outpost/contracts';
import { BlobScout } from '../brand/BlobScout.tsx';
import { hostWords } from '../desktop/host-words.ts';
import { TeammateFace } from '../teammates/TeammateFace.tsx';

export interface AssistantCounts {
  needsYou: number;
  working: number;
}

interface AssistantCardProps {
  view: AssistantSettingsView | undefined;
  counts: AssistantCounts;
  loading: boolean;
  onManage: (() => void) | null;
}

const plural = (count: number, one: string, many: string) =>
  count === 1 ? `1 ${one}` : `${count} ${many}`;

export function assistantStatusLine({ needsYou, working }: AssistantCounts): string {
  if (needsYou === 0 && working === 0) return 'Nothing needs you and nothing is running.';
  const needs =
    needsYou === 0 ? 'Nothing needs you' : `${plural(needsYou, 'item needs', 'items need')} you`;
  const runs =
    working === 0 ? 'nothing is running' : `${plural(working, 'job is', 'jobs are')} running`;
  return `${needs}; ${runs}.`;
}

function runsOnLine(view: AssistantSettingsView | undefined): string {
  const runsOn = view?.runsOn;
  if (!runsOn) return 'Your assistant';
  const model = runsOn.modelLabel ?? runsOn.model;
  return `Your assistant · ${providerName(runsOn.provider)}${model ? ` · ${model}` : ''}`;
}

export function AssistantCard({ view, counts, loading, onManage }: AssistantCardProps) {
  const identity = view?.identity ?? { name: null, face: null };
  const acts = view?.settings.acts ?? 'manual';
  return (
    <section className="hside-card" aria-labelledby="home-title" aria-busy={loading}>
      <div className="hside-who">
        {identity.face ? <TeammateFace face={identity.face} size={48} /> : <BlobScout size={48} />}
        <div>
          <h1 id="home-title">{assistantSpeaker(identity)}</h1>
          <p className="hside-sub">{runsOnLine(view)}</p>
        </div>
      </div>
      <p className="hside-line" aria-live="polite">
        {assistantStatusLine(counts)}
      </p>
      <dl className="hside-facts">
        <dt>Needs you</dt>
        <dd>{counts.needsYou}</dd>
        <dt>Working now</dt>
        <dd>{counts.working}</dd>
        <dt>When it acts</dt>
        <dd>{acts === 'act' ? 'Act' : 'Manual'}</dd>
        <dt>Files</dt>
        <dd>Can’t edit files</dd>
      </dl>
      {onManage ? (
        <button type="button" className="btn line sm" onClick={onManage}>
          Name and settings
        </button>
      ) : (
        <p className="hside-sub">Manage on your {hostWords().computer}</p>
      )}
    </section>
  );
}
