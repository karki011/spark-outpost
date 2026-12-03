import { useId, type ComponentType } from 'react';
import type { HostedEntry, HostedPublishChoice } from '@spark-outpost/contracts';
import { ChoicePicker } from '../ui/ChoicePicker.tsx';
import { BranchIcon, CheckIcon, ClockIcon, ExternalLinkIcon, WarnIcon } from '../ui/icons.tsx';

type PublishEntry = Extract<HostedEntry, { kind: 'publish' }>;
type Outcome = PublishEntry['result']['outcome'];

const OUTCOME: Record<Outcome, { word: string; Icon: ComponentType }> = {
  published: { word: 'Published', Icon: CheckIcon },
  pushed: { word: 'Pushed', Icon: BranchIcon },
  not_published: { word: 'Not published', Icon: WarnIcon },
  publishing: { word: 'Publishing', Icon: ClockIcon },
};

export const PUBLISH_CHOICES: { id: HostedPublishChoice; label: string; description: string }[] = [
  {
    id: 'pull_request',
    label: 'Open a pull request',
    description: 'Spark commits, pushes the run’s branch and opens a pull request',
  },
  {
    id: 'keep',
    label: 'Keep changes on the server',
    description: 'Nothing leaves the server',
  },
];

export function PublishResult({ entry }: { entry: PublishEntry }) {
  const { result } = entry;
  const { word, Icon } = OUTCOME[result.outcome];
  return (
    <li className="hr-publish" data-outcome={result.outcome}>
      <span className="hr-publish-word">
        <Icon />
        {word}
      </span>
      <p>{result.line}</p>
      {result.pull && (
        <a
          className="hr-publish-link"
          href={result.pull.url}
          target="_blank"
          rel="noreferrer noopener"
        >
          Pull request #{result.pull.number}
          <ExternalLinkIcon />
        </a>
      )}
    </li>
  );
}

interface PublishChoiceFieldProps {
  value: HostedPublishChoice;
  disabled?: boolean;
  onChange: (value: HostedPublishChoice) => void;
}

export function PublishChoiceField({ value, disabled = false, onChange }: PublishChoiceFieldProps) {
  const labelId = useId();
  return (
    <div className="field hr-publish-choice">
      <span id={labelId}>When it finishes</span>
      <ChoicePicker
        label="When it finishes"
        describedBy={labelId}
        value={value}
        choices={PUBLISH_CHOICES}
        disabled={disabled}
        onChange={(next) => {
          const picked = PUBLISH_CHOICES.find((choice) => choice.id === next);
          if (picked) onChange(picked.id);
        }}
      />
    </div>
  );
}
