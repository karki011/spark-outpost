import './rules-outside.css';
import { useId, useRef, useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import type { OutsideChangeAnswer, OutsideChangeView } from '@spark-outpost/contracts';
import { createSparkRulesApi, sparkRulesKey } from '../api/spark-rules.ts';
import { usePlaceApi } from '../places/PlaceScope.tsx';
import { usePaneRemote } from '../phone/use-pane-remote.ts';
import { WarnIcon } from '../ui/icons.tsx';
import { RuleDiffList } from '../chat/approvals/RulesEditFacts.tsx';
import { hostWords } from '../desktop/host-words.ts';
import { DisconnectDialog } from '../connectors/DisconnectDialog.tsx';
import { NEVER_ASK_CONFIRM_COPY, NEVER_ASK_CONFIRM_LABEL } from './spark-rules/never-ask-copy.ts';

export const OUTSIDE_TITLE = 'Rules file changed outside Spark';
const OUTSIDE_TEXT =
  'Spark keeps using the rules you last accepted, or its recommended rules if you never accepted any, until you choose. Something other than Spark changed settings.json, perhaps an agent in a mode Spark can’t see.';

const NEVER_ASK_CHANGE = {
  on: 'The file turns Never ask on: Spark’s rules would stop asking and refusing.',
  off: 'The file turns Never ask off.',
};

function ChangeList({ change }: { change: OutsideChangeView }) {
  const rules = change.added.length > 0 || change.removed.length > 0;
  return (
    <>
      {change.neverAsk && (
        <p className="rules-outside-text rules-outside-never-ask">
          <WarnIcon />
          {NEVER_ASK_CHANGE[change.neverAsk]}
        </p>
      )}
      {rules && (
        <RuleDiffList add={change.added} remove={change.removed} label="Changes in the file" />
      )}
      {!rules && !change.neverAsk && (
        <p className="rules-outside-text">No rule changed; only the file’s text did.</p>
      )}
    </>
  );
}

export function RulesOutsideNotice({ change }: { change: OutsideChangeView }) {
  const sparkRulesApi = usePlaceApi(createSparkRulesApi);
  const headingId = useId();
  const queryClient = useQueryClient();
  const { remote } = usePaneRemote();
  const [open, setOpen] = useState(false);
  const [reviewedHash, setReviewedHash] = useState<string | null>(null);
  const useFileButton = useRef<HTMLButtonElement>(null);
  const answer = useMutation({
    mutationFn: (given: OutsideChangeAnswer) => sparkRulesApi.answerOutside(given),
    onSuccess: (rules) => queryClient.setQueryData(sparkRulesKey, rules),
  });
  const keep = (kept: OutsideChangeAnswer['keep']) =>
    answer.mutate({ keep: kept, fileHash: change.fileHash });
  const useFile = () =>
    change.neverAsk === 'on' ? setReviewedHash(change.fileHash) : keep('file');
  const closeConfirmation = () => {
    setReviewedHash(null);
    useFileButton.current?.focus();
  };
  return (
    <section className="rules-outside" role="status" aria-labelledby={headingId}>
      <p className="rules-outside-h" id={headingId}>
        <WarnIcon />
        {OUTSIDE_TITLE}
      </p>
      <p className="rules-outside-text">{OUTSIDE_TEXT}</p>
      {remote ? (
        <p className="rules-outside-text">Review it on your {hostWords().computer}.</p>
      ) : open ? (
        <>
          <ChangeList change={change} />
          <div className="appr-acts">
            <button
              type="button"
              ref={useFileButton}
              className="btn primary sm"
              disabled={answer.isPending}
              onClick={useFile}
            >
              Use the changed file
            </button>
            <button
              type="button"
              className="btn line sm"
              disabled={answer.isPending}
              onClick={() => keep('spark')}
            >
              Put back the accepted rules
            </button>
          </div>
        </>
      ) : (
        <button type="button" className="btn line sm" onClick={() => setOpen(true)}>
          Review
        </button>
      )}
      {reviewedHash !== null && (
        <DisconnectDialog
          copy={NEVER_ASK_CONFIRM_COPY}
          confirmLabel={NEVER_ASK_CONFIRM_LABEL}
          onCancel={closeConfirmation}
          onConfirm={() => {
            closeConfirmation();
            answer.mutate({ keep: 'file', fileHash: reviewedHash });
          }}
        />
      )}
      {answer.isError && (
        <p className="appr-err" role="alert">
          {answer.error.message}
        </p>
      )}
    </section>
  );
}
