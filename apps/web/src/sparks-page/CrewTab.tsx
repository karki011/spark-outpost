import './crew-library.css';
import { providerName, type TeammateStarterId, type TeammateView } from '@spark-outpost/contracts';
import { StarterSuggestions } from '../teammates/StarterSuggestions.tsx';
import { openTeammateSheet } from '../teammates/teammate-store.ts';
import { Skeleton } from '../ui/loading/Skeleton.tsx';
import { PlusIcon, WarnIcon } from '../ui/icons.tsx';
import { BuilderButton } from './builder-button.tsx';
import { CrewEmpty } from './CrewEmpty.tsx';
import { CrewSections } from './CrewSections.tsx';
import { useWorkflows } from '../crew-flows/use-workflows.ts';
import { Segmented } from '../ui/Segmented.tsx';
import { phoneSwitchOff } from '../phone/use-remote-client.ts';

interface CrewFilter {
  search: string;
  provider: string;
}

interface CrewTabProps {
  filter: CrewFilter;
  onFilter: (filter: CrewFilter) => void;
  loading: boolean;
  error: Error | null;
  sparks: readonly TeammateView[];
  starters: readonly TeammateStarterId[];
  locked: boolean;
  onOpen: (sparkId: string) => void;
}

function NoSparks({
  starters,
  locked,
}: {
  starters: readonly TeammateStarterId[];
  locked: boolean;
}) {
  return (
    <CrewEmpty
      title="No Sparks yet"
      lede="A Spark is an agent with its own instructions, skills and model. Hand it a job from any chat."
      after={!locked && <StarterSuggestions starters={starters} />}
    >
      {locked ? (
        <p className="spk-hint">{phoneSwitchOff()}: Change settings.</p>
      ) : (
        <>
          <button
            type="button"
            className="btn primary sm spk-new-spark"
            onClick={() => openTeammateSheet({ kind: 'create' })}
          >
            <PlusIcon /> New Spark
          </button>
          <BuilderButton />
        </>
      )}
    </CrewEmpty>
  );
}

export function CrewTab({
  loading,
  error,
  sparks,
  starters,
  locked,
  onOpen,
  filter,
  onFilter,
}: CrewTabProps) {
  const workflows = useWorkflows().data;
  if (loading) {
    return <Skeleton label="Loading your Sparks" shape="cards" rows={3} />;
  }
  if (error) {
    return (
      <p className="spk-problem" role="alert">
        <WarnIcon /> Couldn’t load your Sparks. {error.message}
      </p>
    );
  }
  if (sparks.length === 0) return <NoSparks starters={starters} locked={locked} />;
  const providers = [...new Set(sparks.map((spark) => spark.provider))];
  const search = filter.search.trim().toLowerCase();
  const shown = sparks.filter(
    (spark) =>
      (!filter.provider || (spark.provider ?? 'default') === filter.provider) &&
      (!search ||
        [spark.name, spark.role, spark.section, spark.instructions].some((value) =>
          value?.toLowerCase().includes(search),
        )),
  );
  return (
    <div className="spk-list">
      <div className="spk-library-filters">
        <input
          type="search"
          aria-label="Search Sparks"
          placeholder="Search Sparks"
          className="inp"
          value={filter.search}
          onChange={(event) => onFilter({ ...filter, search: event.target.value })}
        />
        {providers.length > 1 && (
          <Segmented
            ariaLabel="Agent provider"
            value={filter.provider}
            options={[
              { id: '', label: 'All' },
              ...providers.map((id) => ({
                id: id ?? 'default',
                label: id ? providerName(id) : 'Default',
              })),
            ]}
            onChange={(provider) => onFilter({ ...filter, provider })}
          />
        )}
      </div>
      {shown.length ? (
        <CrewSections
          sparks={shown}
          workflows={workflows}
          onOpen={onOpen}
          filtering={!!(search || filter.provider)}
        />
      ) : (
        <p className="spk-hint" role="status">
          No matching Sparks.{' '}
          <button
            type="button"
            className="btn ghost sm"
            onClick={() => onFilter({ search: '', provider: '' })}
          >
            Clear filters
          </button>
        </p>
      )}
    </div>
  );
}
