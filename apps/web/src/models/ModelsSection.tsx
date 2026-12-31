import { useId, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import type { ProviderCardsView, RetiringPick } from '@spark-outpost/contracts';
import { createModelCardsApi, modelCardsKey } from '../api/model-cards.ts';
import { usePlaceApi } from '../places/PlaceScope.tsx';
import { ProviderMark } from '../brand/ProviderMark.tsx';
import { usePaneRemote } from '../phone/use-pane-remote.ts';
import { RowHelp } from '../settings/RowHelp.tsx';
import {
  cardsNote,
  cliLine,
  ALL_PROVIDERS,
  readSavedProvider,
  shownProvider,
  uncardedNote,
  writeSavedProvider,
} from './model-list.ts';
import { CheckModelsButton, CheckModelsStatus, useCheckModels } from './CheckModels.tsx';
import { checkedLine } from './model-check.ts';
import { DelegationPanel } from './DelegationPanel.tsx';
import { ModelList } from './ModelList.tsx';
import { ProviderChips } from './ProviderChips.tsx';
import { ProviderSummary } from './ProviderSummary.tsx';
import { retiringPickTitle } from './retiring-picks.ts';
import { SwitchPicksButton } from './SwitchPicksButton.tsx';
import './models.css';
import { QueryWait } from '../ui/loading/QueryWait.tsx';
import { Skeleton } from '../ui/loading/Skeleton.tsx';

interface ProviderModelsProps {
  view: ProviderCardsView;
  folded: boolean;
  picks: readonly RetiringPick[];
  check: ReturnType<typeof useCheckModels>['check'];
}

function CliUpdate({ view, check }: Pick<ProviderModelsProps, 'view' | 'check'>) {
  const line = view.connected ? cliLine(view.provider.label, view.cli, view.models) : null;
  if (!line) return null;
  return (
    <p className="mc-cli" role="note">
      <span>{line}</span>
      <CheckModelsButton check={check} />
    </p>
  );
}

function RetiringPicks({ picks }: { picks: readonly RetiringPick[] }) {
  const { remote } = usePaneRemote();
  return picks.map((pick) => (
    <div key={pick.model} className="mc-warn mc-picks" role="note">
      <span>{retiringPickTitle(pick)}</span>
      {pick.successor && !remote && (
        <SwitchPicksButton
          provider={pick.provider}
          from={pick.model}
          to={pick.successor.id}
          label={`Switch to ${pick.successor.label}`}
        />
      )}
    </div>
  ));
}

function ProviderModels({ view, folded, picks, check }: ProviderModelsProps) {
  const headingId = useId();
  const bodyId = useId();
  const [open, setOpen] = useState(!folded);
  const count = view.models.length + view.addedModels.length + view.uncardedModels.length;
  return (
    <section className="mc-provider" aria-labelledby={headingId}>
      <div className="mc-head">
        <ProviderMark providerId={view.provider.provider} size={26} />
        <h4 id={headingId}>{view.provider.label}</h4>
        {!view.connected && <span className="mc-tag">not connected</span>}
        {folded && (
          <button
            type="button"
            className="mc-show-more mc-fold"
            aria-expanded={open}
            aria-controls={bodyId}
            onClick={() => setOpen((current) => !current)}
          >
            {open ? 'Hide models' : `Show ${count} ${count === 1 ? 'model' : 'models'}`}
          </button>
        )}
      </div>
      {open && (
        <div id={bodyId} className="mc-provider-body">
          <ProviderSummary card={view.provider} />
          {view.connected && <p className="mc-checked">{checkedLine(view.modelsCheckedAt)}</p>}
          <CliUpdate view={view} check={check} />
          <RetiringPicks picks={picks} />
          <DelegationPanel view={view} />
          <ModelList view={view} />
          {view.uncardedModels.length > 0 && (
            <p className="mc-warn" role="note">
              {uncardedNote(view.uncardedModels.map((model) => model.label))}
            </p>
          )}
        </div>
      )}
    </section>
  );
}

export function ModelsSection() {
  const modelCardsApi = usePlaceApi(createModelCardsApi);
  const cards = useQuery({ queryKey: modelCardsKey, queryFn: modelCardsApi.get });
  const [saved, setSaved] = useState(readSavedProvider);
  const { check, available } = useCheckModels(cards.data?.providers ?? []);
  if (!cards.data) {
    return (
      <QueryWait query={cards} what="model cards">
        <Skeleton label="Reading model cards" shape="cards" rows={3} />
      </QueryWait>
    );
  }
  const providers = cards.data.providers;
  const selected = shownProvider(
    saved,
    providers.map((view) => view.provider.provider),
  );
  const shown =
    selected === ALL_PROVIDERS
      ? providers
      : providers.filter((view) => view.provider.provider === selected);
  const choose = (provider: string) => {
    setSaved(provider);
    writeSavedProvider(provider);
  };
  return (
    <div className="mc">
      <div className="mc-top">
        <div className="mc-top-row">
          <p className="lede">
            Model cards{' '}
            <RowHelp
              hint="Browse models and choose which ones handle delegated work."
              topic="model cards"
              doc={{ page: 'providers-and-models', heading: 'read-the-model-cards' }}
              text={cardsNote(cards.data.checkedAt)}
            />
          </p>
          {available && <CheckModelsButton check={check} />}
        </div>
        {available && <CheckModelsStatus check={check} />}
      </div>
      <ProviderChips providers={providers} value={selected} onChange={choose} />
      {shown.map((view) => (
        <ProviderModels
          key={`${selected}-${view.provider.provider}`}
          view={view}
          folded={selected === ALL_PROVIDERS && !view.connected}
          check={check}
          picks={cards.data.retiringPicks.filter(
            (pick) => pick.provider === view.provider.provider,
          )}
        />
      ))}
    </div>
  );
}
