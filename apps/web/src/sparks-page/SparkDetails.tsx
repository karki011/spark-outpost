import { useQuery } from '@tanstack/react-query';
import { CAPABILITIES_STALE_MS, capabilitiesQuery, useApi } from '../api/client.ts';
import { modeLabel } from '../chat/composer/mode-summary.ts';
import { useEffect, useId, useState, type FormEvent } from 'react';
import {
  TEAMMATE_SECTION_MAX,
  providerName,
  autonomyLabel,
  teammateSectionSchema,
  type TeammateView,
} from '@spark-outpost/contracts';
import { useProjects } from '../chat/project/use-chat-repos.ts';
import { TeammateIdentityFields } from '../teammates/TeammateFields.tsx';
import {
  changesFrom,
  draftOf,
  draftProblem,
  type TeammateDraft,
} from '../teammates/teammate-draft.ts';
import { requestTeammateDelete } from '../teammates/teammate-store.ts';
import { useTeammates } from '../teammates/use-teammates.ts';
import { HoldToConfirm } from '../ui/HoldToConfirm.tsx';
import { LaptopIcon } from '../ui/icons.tsx';
import { sectionNames } from './crew-sections.ts';
import {
  editIdentity,
  identityEdits,
  identityOf,
  keepIdentityEdits,
  shownIdentity,
  withoutSaved,
  type IdentityEdits,
  type IdentityValues,
} from './identity-drafts.ts';
import { DeleteUsedIn } from './SparkUsedIn.tsx';
import { useSparkSave } from './use-spark-save.ts';
import { phoneSwitchOff } from '../phone/use-remote-client.ts';

interface SparkIdentityProps {
  spark: TeammateView;
  onDeleted: () => void;
}

interface SectionFieldProps {
  value: string;
  onChange: (section: string) => void;
}

function SectionField({ value, onChange }: SectionFieldProps) {
  const listId = useId();
  const { teammates } = useTeammates();
  return (
    <label className="field">
      <span>Section</span>
      <input
        className="inp"
        list={listId}
        value={value}
        maxLength={TEAMMATE_SECTION_MAX}
        placeholder="No section"
        onChange={(event) => onChange(event.target.value)}
      />
      <datalist id={listId}>
        {sectionNames(teammates).map((name) => (
          <option key={name} value={name} />
        ))}
      </datalist>
    </label>
  );
}

export function SparkIdentity({ spark, onDeleted }: SparkIdentityProps) {
  const titleId = useId();
  const [edits, setEdits] = useState<IdentityEdits>(() => identityEdits(spark.id));
  const [touched, setTouched] = useState(false);
  const save = useSparkSave(spark.id);
  const saved = identityOf(spark);
  const shown = shownIdentity(saved, edits);
  const draft: TeammateDraft = { ...draftOf(spark), ...shown };
  const parsedSection = teammateSectionSchema.safeParse(shown.section);
  const problem = draftProblem(draft) ?? parsedSection.error?.issues[0]?.message ?? null;
  const nextSection = shown.section.trim() || null;
  const { name, role, face } = changesFrom(spark, draft);
  const changes = {
    ...(name !== undefined ? { name } : {}),
    ...(role !== undefined ? { role } : {}),
    ...(face !== undefined ? { face } : {}),
    ...(nextSection !== spark.section ? { section: nextSection } : {}),
  };
  const unchanged = Object.keys(changes).length === 0;
  useEffect(() => {
    keepIdentityEdits(spark.id, edits);
  }, [spark.id, edits]);
  const edit = (next: Partial<IdentityValues>) => {
    save.reset();
    setEdits(editIdentity(saved, edits, { ...shown, ...next }));
  };
  const submit = (event: FormEvent) => {
    event.preventDefault();
    setTouched(true);
    if (problem || unchanged) return;
    const sent = shown;
    void save.mutateAsync(changes).then(
      () => setEdits((current) => withoutSaved(current, sent)),
      () => {},
    );
  };
  const shownProblem = (touched && problem) || save.error?.message;
  return (
    <section className="spk-box" aria-labelledby={titleId}>
      <h2 id={titleId}>Name and look</h2>
      <form className="spk-identity" onSubmit={submit} noValidate>
        <TeammateIdentityFields
          draft={draft}
          nameInvalid={touched && !draft.name.trim()}
          onChange={(next) => edit({ name: next.name, role: next.role, face: next.face })}
        />
        <SectionField value={shown.section} onChange={(section) => edit({ section })} />
        <div className="spk-details-acts">
          {shownProblem && (
            <p className="spk-problem" role="alert">
              {shownProblem}
            </p>
          )}
          <button type="submit" className="btn primary sm" disabled={save.isPending || unchanged}>
            Save
          </button>
        </div>
      </form>
      <div className="tm-danger">
        <DeleteUsedIn sparkId={spark.id} name={spark.name} />
        <HoldToConfirm
          label={`Hold to delete ${spark.name}`}
          hint="Its chats stay and lose the link. You get 10 seconds to undo."
          holdingHint="Keep holding. Let go now to cancel."
          releasedHint="Released early. Nothing happened."
          onConfirm={() => {
            requestTeammateDelete({ id: spark.id, name: spark.name });
            onDeleted();
          }}
        />
      </div>
    </section>
  );
}

function useAgentLine(spark: TeammateView): string {
  const api = useApi();
  const capabilities = useQuery({
    ...capabilitiesQuery(spark.provider ?? 'claude', api),
    staleTime: CAPABILITIES_STALE_MS,
    enabled: spark.provider !== null && spark.agentMode !== null,
  });
  const agent = spark.provider ? providerName(spark.provider) : 'Default agent';
  return `${agent} · ${modeLabel(capabilities.data?.modes ?? [], spark.agentMode)}`;
}

export function SparkSummary({ spark }: { spark: TeammateView }) {
  const agent = useAgentLine(spark);
  const projects = useProjects();
  const project = projects.data?.find((entry) => entry.id === spark.projectIds[0]);
  return (
    <div className="spk-summary">
      <dl className="spk-facts">
        <dt>Role</dt>
        <dd>{spark.role || 'None'}</dd>
        <dt>Section</dt>
        <dd>{spark.section ?? 'None'}</dd>
        <dt>Agent and mode</dt>
        <dd>{agent}</dd>
        <dt>Spark autonomy</dt>
        <dd>{spark.level ? autonomyLabel(spark.level) : 'Spark default'}</dd>
        <dt>Default camp</dt>
        <dd>{project?.name ?? 'No camp'}</dd>
      </dl>
      <p className="spk-mac-only">
        <LaptopIcon /> {phoneSwitchOff()}: Change settings.
      </p>
    </div>
  );
}
