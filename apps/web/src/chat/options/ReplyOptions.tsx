import { useId } from 'react';
import type { Approval } from '@spark-outpost/contracts';
import { queueOption } from '../composer/pending-draft.ts';
import { isCheckpoint } from '../checkpoints/checkpoint-model.ts';
import { Markdown } from '../markdown/Markdown.tsx';
import { withoutOptionList } from './reply-options.ts';
import { setShownAsList, useShownAsList } from './shown-as-list.ts';
import './reply-options.css';

interface ReplyTextProps {
  text: string;
  streaming: boolean;
  options: readonly string[];
  runId: string;
  conversationId: string;
}

export function askedQuestions(approvals: readonly Approval[]): boolean {
  return approvals.some(
    (approval) => isCheckpoint(approval) && approval.payload.checkpoint.kind === 'clarify',
  );
}

function OptionButtons({
  options,
  conversationId,
}: Pick<ReplyTextProps, 'options' | 'conversationId'>) {
  const hintId = useId();
  return (
    <div
      className="reply-options"
      role="group"
      aria-label="Reply options"
      aria-describedby={hintId}
    >
      <span id={hintId} className="sr-only">
        Puts the choice in the message box. Nothing is sent until you press Enter.
      </span>
      {options.map((option) => (
        <button
          key={option}
          type="button"
          className="btn line sm wrap reply-option"
          onClick={() => queueOption(conversationId, option, options)}
        >
          {option}
        </button>
      ))}
    </div>
  );
}

export function ReplyText({ text, streaming, options, runId, conversationId }: ReplyTextProps) {
  const asList = useShownAsList(runId);
  const offered = options.length > 0;
  return (
    <>
      <Markdown text={offered && !asList ? withoutOptionList(text) : text} streaming={streaming} />
      {offered && !asList && <OptionButtons options={options} conversationId={conversationId} />}
      {offered && (
        <button
          type="button"
          className="reply-options-toggle"
          onClick={() => setShownAsList(runId, !asList)}
        >
          {asList ? 'Show as buttons' : 'Show as list'}
        </button>
      )}
    </>
  );
}
