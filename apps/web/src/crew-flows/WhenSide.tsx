import { useId } from 'react';
import { useQuery } from '@tanstack/react-query';
import { providerIdSchema, providerName, type ExpandedStep } from '@spark-outpost/contracts';
import { CAPABILITIES_STALE_MS, capabilitiesQuery } from '../api/client.ts';
import { Switch } from '../ui/Switch.tsx';
import { modeLabel } from '../chat/composer/mode-summary.ts';
import { modelName } from '../tasks/model-names.ts';
import { useProjects } from '../chat/project/use-chat-repos.ts';
import { useAddFolder } from '../projects/use-add-folder.tsx';
import { ChoicePicker } from '../ui/ChoicePicker.tsx';
import { FoldRow } from './FoldRow.tsx';
import type { CrewSpark } from './spark-lookup.ts';
import { agentsLine, mayDoChanged, mayDoLine } from './when-summary.ts';
import {
  ANY_PROJECT,
  MIXED_PROJECTS,
  setWhere,
  whereValue,
  type TriggersDraft,
  type WorkflowDraft,
} from './workflow-draft.ts';

interface WhereCardProps {
  draft: WorkflowDraft;
  onChange: (draft: WorkflowDraft) => void;
}

export function WhereCard({ draft, onChange }: WhereCardProps) {
  const ids = useId();
  const projects = useProjects();
  const adder = useAddFolder({ onAdded: (project) => onChange(setWhere(draft, project.id)) });
  const value = whereValue(draft);
  const choices = [
    ...(value === MIXED_PROJECTS
      ? [{ id: MIXED_PROJECTS, label: 'Different for the schedule and the triggers' }]
      : []),
    {
      id: ANY_PROJECT,
      label: 'Any camp',
      description: 'Triggers in every chat. Scheduled runs with no camp.',
    },
    ...(projects.data ?? []).map((project) => ({
      id: project.id,
      label: project.name,
      description: project.displayPath,
    })),
  ];
  return (
    <section className="wf-card-box" role="group" aria-labelledby={`${ids}-title`}>
      <header className="wf-card-head">
        <span>
          <h3 id={`${ids}-title`}>Where</h3>
          <small id={`${ids}-hint`}>One setting for the schedule and every trigger.</small>
        </span>
      </header>
      <div className="wf-sched-field">
        <span>Camp</span>
        <ChoicePicker
          label="Camp"
          showNote={false}
          describedBy={`${ids}-hint`}
          choices={choices}
          value={value}
          actions={adder.actions}
          onChange={(id) => {
            if (id !== MIXED_PROJECTS) onChange(setWhere(draft, id === ANY_PROJECT ? null : id));
          }}
        />
        {adder.flow}
      </div>
      <p className="wf-hint" role="status">
        {value === MIXED_PROJECTS &&
          'The schedule and the triggers were saved with different camps. Picking one here sets both.'}
        {value === ANY_PROJECT &&
          'Triggers start runs in chats of any camp. A scheduled run works in a chat with no camp, from text alone.'}
        {value !== MIXED_PROJECTS &&
          value !== ANY_PROJECT &&
          'Triggers start runs only in this camp’s chats. Scheduled runs work in this camp.'}
      </p>
    </section>
  );
}

function ModeWords({ spark }: { spark: CrewSpark }) {
  const known = providerIdSchema.safeParse(spark.provider);
  const capabilities = useQuery({
    ...capabilitiesQuery(known.data ?? 'claude'),
    staleTime: CAPABILITIES_STALE_MS,
    enabled: known.success && (spark.agentMode !== null || spark.model !== null),
  });
  const agent = known.success
    ? [
        providerName(known.data),
        spark.model ? modelName(capabilities.data?.models ?? [], spark.model) : null,
      ]
        .filter(Boolean)
        .join(' · ')
    : 'Agent and model from the chat';
  const mode = spark.agentMode
    ? `${modeLabel(capabilities.data?.modes ?? [], spark.agentMode)} mode`
    : 'Mode from the chat';
  return (
    <>
      {agent} · {mode}
    </>
  );
}

interface MoreSettingsProps {
  steps: readonly Pick<ExpandedStep, 'sparkId'>[];
  sparkById: ReadonlyMap<string, CrewSpark>;
  triggers: TriggersDraft;
  onTriggers: (triggers: TriggersDraft) => void;
}

interface SettingSwitchProps {
  label: string;
  hint: string;
  checked: boolean;
  onChange: (checked: boolean) => void;
}

function SettingSwitch({ label, hint, checked, onChange }: SettingSwitchProps) {
  const id = useId();
  return (
    <div className="wf-trigger-head">
      <span>
        <b>{label}</b>
        <small id={id}>{hint}</small>
      </span>
      <Switch label={label} checked={checked} describedBy={id} onChange={onChange} />
    </div>
  );
}

export function MoreSettings({ steps, sparkById, triggers, onTriggers }: MoreSettingsProps) {
  const sparkIds = [...new Set(steps.map((step) => step.sparkId))];
  const agents = agentsLine(steps, sparkById);
  const edit = (patch: Partial<TriggersDraft>) => onTriggers({ ...triggers, ...patch });
  return (
    <section className="wf-card-box" role="group" aria-label="More settings">
      <header className="wf-card-head">
        <h3>More settings</h3>
      </header>
      <FoldRow title="Agents" preview={agents.line} initiallyOpen={agents.differs}>
        <dl className="wf-maydo">
          {sparkIds.map((sparkId) => {
            const spark = sparkById.get(sparkId);
            return (
              <div key={sparkId}>
                <dt>{spark?.name ?? 'Missing Spark'}</dt>
                <dd>{spark ? <ModeWords spark={spark} /> : 'This Spark no longer exists'}</dd>
              </div>
            );
          })}
        </dl>
        {sparkIds.length === 0 && <p className="wf-hint">No steps yet.</p>}
        <p className="wf-hint">
          To change a Spark’s agent, model or mode, open it on the Crew tab.
        </p>
      </FoldRow>
      <FoldRow
        title="What runs may do"
        preview={mayDoLine(triggers)}
        initiallyOpen={mayDoChanged(triggers)}
      >
        <p className="wf-hint">
          Every step reads and reports unless you turn one on. Edits, commits, pushes, pull requests
          and installs are refused; other commands follow the Spark’s mode.
        </p>
        <SettingSwitch
          label="Triggered and scheduled runs may change files"
          hint="Steps on Claude may edit files in the chat’s own worktree and leave them uncommitted. Commits, pushes and pull requests stay refused. Runs before publish only read."
          checked={triggers.edits}
          onChange={(edits) => edit({ edits })}
        />
        <SettingSwitch
          label="Steps may update the branch from its base"
          hint="In any run in a chat with its own worktree, steps on Claude may merge the base into the chat’s branch, or rebase while it isn’t pushed yet, and edit files to resolve conflicts. Pushes stay refused. Runs before publish only read."
          checked={triggers.updateBase}
          onChange={(updateBase) => edit({ updateBase })}
        />
        <SettingSwitch
          label="Tell the chat’s agent only when there are findings"
          hint="Steps mark what they find as Critical, High, Medium or Low. The chat’s agent gets only those lines, and nothing when a run finishes with none. Off, it gets the last steps’ replies after every run."
          checked={triggers.quietWhenClean}
          onChange={(quietWhenClean) => edit({ quietWhenClean })}
        />
      </FoldRow>
    </section>
  );
}
