import { useRef, useState } from 'react';
import type { SparkRules } from '@spark-outpost/contracts';
import { sparkRulesApi } from '../../api/spark-rules.ts';
import { DisconnectDialog } from '../../connectors/DisconnectDialog.tsx';
import { UnlockIcon } from '../../ui/icons.tsx';
import { SwitchSettingRow } from '../SwitchSettingRow.tsx';
import { useRulesWrite } from './use-spark-rules.ts';

const NEVER_ASK_LABEL = 'Never ask';

const CONFIRM_COPY = {
  title: 'Never ask?',
  text: 'Spark stops asking and refusing under its rules. Deletes outside the camp folders, cloud deletes, changes to secret files, instruction files and git config, pushes, force pushes and pull requests then run without a card, and so does anything a web page or file the agent reads tells it to do. In Bypass permissions and Full access no card appears at all; other modes ask only what the mode asks. Your company’s rules, the agent’s own questions and plans, macOS prompts and sign-ins stay, and every action is still recorded.',
};

const HINT =
  'Spark’s rules stop asking and refusing, in every chat on this computer. Your company’s rules still apply.';

export function NeverAskSetting({ rules, editable }: { rules: SparkRules; editable: boolean }) {
  const save = useRulesWrite((on: boolean) => sparkRulesApi.setNeverAsk(on));
  const [confirming, setConfirming] = useState(false);
  const row = useRef<HTMLDivElement>(null);
  if (!rules.neverAskOffered) return null;
  const close = () => {
    setConfirming(false);
    row.current?.querySelector('button')?.focus();
  };
  const change = (on: boolean) => {
    if (on) setConfirming(true);
    else save.mutate(false);
  };
  return (
    <div ref={row} className="rules-never-ask">
      <SwitchSettingRow
        label={NEVER_ASK_LABEL}
        hint={HINT}
        checked={rules.neverAsk === true}
        disabled={!editable || save.isPending}
        onChange={change}
      />
      {rules.neverAsk && (
        <p className="rules-never-ask-on" role="status">
          <UnlockIcon />
          <span>Never ask is on. Your own rules below are kept but not applied.</span>
        </p>
      )}
      {save.error && (
        <p className="set-hint rules-error" role="alert">
          {save.error.message}
        </p>
      )}
      {confirming && (
        <DisconnectDialog
          copy={CONFIRM_COPY}
          confirmLabel="Turn on Never ask"
          onCancel={close}
          onConfirm={() => {
            close();
            save.mutate(true);
          }}
        />
      )}
    </div>
  );
}
