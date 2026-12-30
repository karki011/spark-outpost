import { useRef, useState } from 'react';
import type { SparkRules } from '@spark-outpost/contracts';
import { createSparkRulesApi } from '../../api/spark-rules.ts';
import { DisconnectDialog } from '../../connectors/DisconnectDialog.tsx';
import { usePlaceApi } from '../../places/PlaceScope.tsx';
import { UnlockIcon } from '../../ui/icons.tsx';
import { SwitchSettingRow } from '../SwitchSettingRow.tsx';
import { NEVER_ASK_CONFIRM_COPY, NEVER_ASK_CONFIRM_LABEL } from './never-ask-copy.ts';
import { useRulesWrite } from './use-spark-rules.ts';

const NEVER_ASK_LABEL = 'Never ask';

const HINT =
  'Spark’s rules stop asking and refusing, in every chat on this computer. Your company’s rules still apply.';

export function NeverAskSetting({ rules, editable }: { rules: SparkRules; editable: boolean }) {
  const sparkRulesApi = usePlaceApi(createSparkRulesApi);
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
          copy={NEVER_ASK_CONFIRM_COPY}
          confirmLabel={NEVER_ASK_CONFIRM_LABEL}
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
