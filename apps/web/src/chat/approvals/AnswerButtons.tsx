import type { ApprovalScope } from '@spark-outpost/contracts';
import { Button } from '../../ui/Button.tsx';
import { Keys } from '../../ui/Keys.tsx';
import { AlwaysAllow } from './AlwaysAllowMenu.tsx';
import type { AnswerChoices } from './answer-choices.ts';

interface AnswerButtonsProps {
  choices: AnswerChoices;
  busy: boolean;
  keys: boolean;
  size?: 'xs' | 'sm';
  onAnswer: (optionId: string, scope?: ApprovalScope) => void;
}

export function AnswerButtons({ choices, busy, keys, size = 'sm', onAnswer }: AnswerButtonsProps) {
  const { allow, deny } = choices;
  return (
    <>
      {allow && (
        <Button
          tone="soft"
          className={size}
          aria-keyshortcuts={keys ? 'Enter' : undefined}
          disabled={busy || Boolean(allow.unavailableReason)}
          title={allow.unavailableReason}
          onClick={() => onAnswer(allow.optionId)}
        >
          {choices.allowLabel}
          {keys && <Keys keys={['⏎']} className="key-hint" />}
        </Button>
      )}
      <AlwaysAllow
        choices={choices.always}
        label={choices.alwaysLabel}
        size={size}
        disabled={busy}
        onChoose={(choice) => onAnswer(choice.optionId, choice.scope)}
      />
      {deny && (
        <button
          type="button"
          className={`btn line ${size} deny`}
          aria-keyshortcuts={keys ? 'Escape' : undefined}
          disabled={busy}
          onClick={() => onAnswer(deny.optionId)}
        >
          {deny.name}
          {keys && <Keys keys={['Esc']} className="key-hint" />}
        </button>
      )}
      {choices.otherRejects.map((option) => (
        <button
          key={option.optionId}
          type="button"
          className={`btn ghost ${size} deny`}
          disabled={busy}
          onClick={() => onAnswer(option.optionId)}
        >
          {option.name}
        </button>
      ))}
    </>
  );
}
