import './spark-check.css';
import { useId, useMemo, useRef, useState, type FormEvent } from 'react';
import { WORKFLOW_PROMPT_MAX } from '@spark-outpost/contracts';
import { useProjects } from '../chat/project/use-chat-repos.ts';
import { ScheduleTiming } from '../crew-flows/ScheduleTiming.tsx';
import { editSchedule } from '../crew-flows/schedule-model.ts';
import { useWorkflows } from '../crew-flows/use-workflows.ts';
import { ANY_PROJECT, type ScheduleDraft } from '../crew-flows/workflow-draft.ts';
import { hostWords } from '../desktop/host-words.ts';
import { useAddFolder } from '../projects/use-add-folder.tsx';
import { ChoicePicker } from '../ui/ChoicePicker.tsx';
import { ModalFrame } from '../ui/ModalFrame.tsx';
import {
  blankCheckForm,
  checkBaseline,
  checkDraft,
  checkName,
  checkProblems,
  hasProblem,
  type CheckForm,
} from './spark-check.ts';
import { useSparkCheck } from './use-spark-check.ts';

interface SparkCheckDialogProps {
  spark: { id: string; name: string };
  onCreated: (workflowId: string) => void;
  onClose: () => void;
}

export function SparkCheckDialog({ spark, onCreated, onClose }: SparkCheckDialogProps) {
  const ids = useId();
  const formRef = useRef<HTMLFormElement>(null);
  const [form, setForm] = useState<CheckForm>(() => blankCheckForm(checkBaseline(new Date())));
  const [tried, setTried] = useState(false);
  const check = useSparkCheck(spark);
  const workflows = useWorkflows();
  const projects = useProjects();
  const adder = useAddFolder({
    onAdded: (project) => setForm((current) => ({ ...current, projectId: project.id })),
  });
  const name = check.savedName ?? checkName(spark.name, workflows.data ?? []);
  const problems = useMemo(
    () => checkProblems(checkDraft(spark, form, name, checkBaseline(new Date()))),
    [spark, form, name],
  );
  const shown = tried ? problems : { duty: null, every: null, hours: null };
  const computer = hostWords().computer;

  const editTiming = (patch: Partial<ScheduleDraft>) =>
    setForm({ ...form, schedule: editSchedule(form.schedule, patch, new Date()) });

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setTried(true);
    if (hasProblem(problems)) {
      const field = problems.duty
        ? `#${CSS.escape(`${ids}-duty`)}`
        : problems.every
          ? '.wf-sched-num'
          : 'input[aria-label="Until"]';
      formRef.current?.querySelector<HTMLElement>(field)?.focus();
      return;
    }
    if (check.saving) return;
    const created = await check.create(form);
    if (created !== null) onCreated(created);
  };

  const choices = [
    {
      id: ANY_PROJECT,
      label: 'No project',
      description: 'The check works from its instructions alone.',
    },
    ...(projects.data ?? []).map((project) => ({
      id: project.id,
      label: project.name,
      description: project.displayPath,
    })),
  ];
  const formId = `${ids}-form`;

  return (
    <ModalFrame
      className="spk-check"
      labelledBy={`${ids}-title`}
      describedBy={`${ids}-lead`}
      busy={check.saving}
      failure={check.failure}
      footClassName="spk-check-foot"
      foot={
        <>
          <button type="button" className="btn line sm" onClick={onClose}>
            Cancel
          </button>
          <button type="submit" form={formId} className="btn primary sm" disabled={check.saving}>
            {check.saving ? 'Creating…' : 'Create check'}
          </button>
        </>
      }
      onClose={onClose}
    >
      <h2 id={`${ids}-title`}>Check on a schedule</h2>
      <p id={`${ids}-lead`} className="spk-check-hint">
        {spark.name} checks at the times you pick and tells the chat’s agent only when it finds
        something.
      </p>
      <form
        ref={formRef}
        id={formId}
        className="spk-check-form"
        noValidate
        onSubmit={(event) => void submit(event)}
      >
        <div className="spk-check-field">
          <label htmlFor={`${ids}-duty`} className="spk-check-label">
            What to check
          </label>
          <textarea
            id={`${ids}-duty`}
            className="inp spk-check-duty"
            rows={3}
            data-autofocus
            maxLength={WORKFLOW_PROMPT_MAX}
            value={form.duty}
            placeholder="Tell me when a ticket of mine has sat in Review for two days."
            aria-invalid={shown.duty !== null || undefined}
            aria-describedby={`${ids}-duty-problem`}
            onChange={(event) => setForm({ ...form, duty: event.target.value })}
          />
          <p id={`${ids}-duty-problem`} className="spk-check-problem" role="status">
            {shown.duty}
          </p>
        </div>
        <fieldset className="spk-check-field spk-check-timing">
          <legend className="spk-check-label">How often</legend>
          <ScheduleTiming
            schedule={form.schedule}
            everyProblem={shown.every}
            hoursProblem={shown.hours}
            onEdit={editTiming}
          />
        </fieldset>
        <div className="spk-check-field">
          <span className="spk-check-label">Project</span>
          <ChoicePicker
            label="Project"
            showNote={false}
            describedBy={`${ids}-where`}
            choices={choices}
            value={form.projectId ?? ANY_PROJECT}
            actions={adder.actions}
            onChange={(id) => setForm({ ...form, projectId: id === ANY_PROJECT ? null : id })}
          />
          {adder.flow}
          <p id={`${ids}-where`} className="spk-check-hint">
            Findings go to the workflow’s own chat.
          </p>
        </div>
      </form>
      <ul className="spk-check-notes">
        <li>Missed checks are skipped, not caught up.</li>
        <li>Checks run only while Spark is open on your {computer}.</li>
        <li>Saved as the workflow “{name}”. It opens in the editor so you can change anything.</li>
      </ul>
    </ModalFrame>
  );
}
