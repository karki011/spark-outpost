import './home-handoff.css';
import { useId } from 'react';
import { SparkJobFacts } from '../chat/approvals/SparkJobFacts.tsx';
import { useAddFolder } from '../projects/use-add-folder.tsx';
import { ChoicePicker } from '../ui/ChoicePicker.tsx';
import { ModalFrame } from '../ui/ModalFrame.tsx';
import { handoffAction, type HandoffCamp, type HandoffDraft } from './handoff-model.ts';

const NO_CAMP = '';

interface ConfirmHandoffProps {
  draft: HandoffDraft;
  from: string;
  camps: readonly HandoffCamp[];
  campId: string | null;
  busy: boolean;
  failure: string | null;
  onCamp: (campId: string | null) => void;
  onConfirm: () => void;
  onClose: () => void;
}

export function ConfirmHandoff(props: ConfirmHandoffProps) {
  const { draft, camps, campId } = props;
  const ids = useId();
  const camp = camps.find((entry) => entry.id === campId) ?? null;
  const adder = useAddFolder({ onAdded: (project) => props.onCamp(project.id) });
  return (
    <ModalFrame
      className="hhand"
      labelledBy={`${ids}-title`}
      describedBy={`${ids}-lead`}
      busy={props.busy}
      failure={props.failure}
      footClassName="hhand-foot"
      foot={
        <>
          <button
            type="button"
            className="btn line sm"
            disabled={props.busy}
            onClick={props.onClose}
          >
            Cancel
          </button>
          <button
            type="button"
            className="btn primary sm"
            data-autofocus
            disabled={props.busy}
            onClick={props.onConfirm}
          >
            {props.busy ? 'Handing off…' : 'Hand off'}
          </button>
        </>
      }
      onClose={props.onClose}
    >
      <h2 id={`${ids}-title`}>Confirm handoff</h2>
      <p id={`${ids}-lead`} className="hhand-lead">
        {props.from} hands one job to {draft.spark.name}. It gets this request and its own
        instructions, never your other chats.
      </p>
      <div className="hhand-camp">
        <span aria-hidden="true">Camp</span>
        <ChoicePicker
          label="Camp"
          showNote={false}
          choices={[
            { id: NO_CAMP, label: 'No camp' },
            ...camps.map((entry) => ({ id: entry.id, label: entry.name })),
          ]}
          value={campId ?? NO_CAMP}
          actions={adder.actions}
          disabled={props.busy}
          onChange={(id) => props.onCamp(id || null)}
        />
        {adder.flow}
      </div>
      <SparkJobFacts action={handoffAction(draft, camp)} />
    </ModalFrame>
  );
}
