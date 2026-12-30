import { RowHelp } from '../RowHelp.tsx';
import './spark-rules.css';
import type { SetSparkRuleRequest, SparkRuleChoice, SparkRules } from '@spark-outpost/contracts';
import { createSparkRulesApi } from '../../api/spark-rules.ts';
import { usePlaceApi } from '../../places/PlaceScope.tsx';
import { usePaneRemote } from '../../phone/use-pane-remote.ts';
import { LockIcon } from '../../ui/icons.tsx';
import { QueryWait } from '../../ui/loading/QueryWait.tsx';
import { Skeleton } from '../../ui/loading/Skeleton.tsx';
import { RulesOutsideNotice } from '../RulesOutsideNotice.tsx';
import { GhAllowedList } from './GhAllowedList.tsx';
import { NeverAskSetting } from './NeverAskSetting.tsx';
import { RULE_GROUPS } from './rule-rows.ts';
import { RuleRow } from './RuleRow.tsx';
import { RulesActions } from './RulesActions.tsx';
import { RulesFileProblems, UnusedEntries } from './UnusedEntries.tsx';
import { useRulesWrite, useSparkRules } from './use-spark-rules.ts';
import { hostWords } from '../../desktop/host-words.ts';

function RuleGroups({ rules, editable }: { rules: SparkRules; editable: boolean }) {
  const sparkRulesApi = usePlaceApi(createSparkRulesApi);
  const save = useRulesWrite((change: SetSparkRuleRequest) => sparkRulesApi.setRule(change));
  const stateOf = (row: string) => rules.rows.find((state) => state.row === row);
  return (
    <>
      {save.error && (
        <p className="set-hint rules-error" role="alert">
          {save.error.message}
        </p>
      )}
      {RULE_GROUPS.map((group) => (
        <section key={group.id} className="rules-group" aria-labelledby={`rules-${group.id}`}>
          <div className="settings-heading ">
            <h4 id={`rules-${group.id}`}>{group.title}</h4>{' '}
            {group.note && <RowHelp topic={group.title} text={group.note} />}
          </div>
          {group.rows.map((copy) => {
            const state = stateOf(copy.row);
            return (
              state && (
                <RuleRow
                  key={copy.row}
                  copy={copy}
                  state={state}
                  editable={editable}
                  onChange={(choice) => save.mutate({ row: copy.row, choice })}
                />
              )
            );
          })}
          {group.id === 'github' && <GhAllowedList entries={rules.ghAllowed} editable={editable} />}
        </section>
      ))}
    </>
  );
}

const SUMMARY: readonly [SparkRuleChoice, string][] = [
  ['deny', 'refused'],
  ['ask', 'ask first'],
  ['allow', 'allowed'],
  ['mode', 'follow the agent’s mode'],
];

function rulesSummary(rows: SparkRules['rows']): string {
  return SUMMARY.map(([choice, words]) => {
    const count = rows.filter((row) => row.choice === choice).length;
    return count > 0 ? `${count} ${words}` : null;
  })
    .filter(Boolean)
    .join(' · ');
}

function RulesPage({ rules }: { rules: SparkRules }) {
  const { remote } = usePaneRemote();
  const editable = !remote && !rules.malformed;
  return (
    <>
      {remote ? (
        <p className="set-hint">Spark rules change on the {hostWords().computer}.</p>
      ) : (
        <RulesActions malformed={rules.malformed} />
      )}
      <p className="rules-summary" role="status">
        {rulesSummary(rules.rows)}
      </p>
      {rules.outsideChange && <RulesOutsideNotice change={rules.outsideChange} />}
      <RulesFileProblems rules={rules} />
      <NeverAskSetting rules={rules} editable={editable} />
      <RuleGroups rules={rules} editable={editable} />
      <UnusedEntries rules={rules} />
      <p className="rules-kept">
        <LockIcon />
        <span>
          Always kept, so an agent can&apos;t give itself more: agents never edit these settings
          files and never reach Spark&apos;s own ports.
        </span>
      </p>
    </>
  );
}

export function SparkRulesSection() {
  const rules = useSparkRules();
  return (
    <>
      <QueryWait query={rules} what="Spark rules">
        <Skeleton label="Loading Spark rules" rows={6} />
      </QueryWait>
      {rules.data && <RulesPage rules={rules.data} />}
    </>
  );
}
