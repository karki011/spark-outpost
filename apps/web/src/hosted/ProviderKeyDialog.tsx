import { useId, useState, type FormEvent } from 'react';
import { HOSTED_KEY_MAX_LENGTH, type HostedProviderStatus } from '@spark-outpost/contracts';
import { ModalFrame } from '../ui/ModalFrame.tsx';

interface ProviderKeyDialogProps {
  provider: HostedProviderStatus;
  saving: boolean;
  failure: string | null;
  onSave: (key: string) => void;
  onClose: () => void;
}

const HINTS: Record<HostedProviderStatus['id'], string> = {
  claude:
    'Paste an Anthropic API key, or a token from claude setup-token. A browser sign-in doesn’t work on a server.',
  zai: 'Paste a Z.ai API key from the Z.ai console. Runs on Z.ai use Z.ai billing.',
};

export function ProviderKeyDialog({
  provider,
  saving,
  failure,
  onSave,
  onClose,
}: ProviderKeyDialogProps) {
  const titleId = useId();
  const textId = useId();
  const formId = useId();
  const [key, setKey] = useState('');
  const ready = key.trim() !== '' && !/\s/.test(key.trim());
  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (ready && !saving) onSave(key.trim());
  };
  return (
    <ModalFrame
      className="hp-dialog"
      labelledBy={titleId}
      describedBy={textId}
      busy={saving}
      failure={failure}
      footClassName="hp-dialog-foot"
      foot={
        <>
          <button type="button" className="btn line sm" disabled={saving} onClick={onClose}>
            Cancel
          </button>
          <button
            type="submit"
            form={formId}
            className="btn primary sm"
            disabled={!ready || saving}
          >
            {saving ? 'Saving…' : 'Save key'}
          </button>
        </>
      }
      onClose={onClose}
    >
      <h3 id={titleId}>
        {provider.keySet ? `Replace the ${provider.name} key` : `Add a ${provider.name} key`}
      </h3>
      <p id={textId}>
        {HINTS[provider.id]} It’s stored encrypted on this Spark and never shown again.
      </p>
      <form id={formId} className="hp-dialog-form" onSubmit={submit}>
        <label className="field">
          <span>API key</span>
          <input
            className="inp"
            type="password"
            autoComplete="off"
            spellCheck={false}
            maxLength={HOSTED_KEY_MAX_LENGTH}
            data-autofocus
            value={key}
            onChange={(event) => setKey(event.target.value)}
          />
        </label>
      </form>
    </ModalFrame>
  );
}
