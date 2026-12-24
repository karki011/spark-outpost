import './follow-up-goals.css';
import { useId, useState, type FormEvent } from 'react';
import {
  goalFor,
  goalKeySchema,
  prGoalEditSchema,
  type Profile,
  type PrGoal,
  type PrGoalEdit,
  type PrWatch,
} from '@spark-outpost/contracts';
import { useRemoteClient } from '../phone/use-remote-client.ts';
import { ChoicePicker } from '../ui/ChoicePicker.tsx';
import { SettingRow } from './SettingRow.tsx';
import { useProfileSetting } from './use-profile-setting.ts';

function describeGoal(goal: PrGoal) {
  return [
    'Clean PR',
    goal.score && goal.score.bot + ' ≥ ' + goal.score.minimum + '/5',
    goal.cap && 'up to ' + goal.cap + (goal.cap === 1 ? ' round' : ' rounds'),
  ]
    .filter(Boolean)
    .join(' · ');
}

type FormProps = { profile: Profile; target: string; initial: PrGoal; disabled: boolean };

function GoalForm({ profile, target, initial, disabled }: FormProps) {
  const [bot, setBot] = useState(initial.score?.bot ?? '');
  const [minimum, setMinimum] = useState(initial.score?.minimum ?? 5);
  const [cap, setCap] = useState(initial.cap?.toString() ?? '');
  const [problem, setProblem] = useState('');
  const entry = profile.prGoals?.[target];
  const [submitted, setSubmitted] = useState(false);
  const setting = useProfileSetting<PrGoalEdit | null>(null, (edit) => ({ prGoalEdit: edit! }));
  const submit = (event: FormEvent) => {
    event.preventDefault();
    const goal = { score: bot ? { bot, minimum } : null, cap: cap ? Number(cap) : null };
    const parsed = prGoalEditSchema.safeParse({ target, goal });
    if (!parsed.success) {
      setProblem(parsed.error.issues[0]?.message ?? 'Check the goal.');
      return;
    }
    setProblem('');
    setSubmitted(true);
    setting.set(parsed.data);
  };
  const waiting = !!setting.value;
  const missing = bot && !profile.prFollowUpBots.includes(bot);
  return (
    <form className="follow-goal" onSubmit={submit}>
      <div className="goal-field">
        Review bot
        <ChoicePicker
          label="Review bot"
          value={bot}
          choices={[
            { id: '', label: 'No score required' },
            ...profile.prFollowUpBots.map((login) => ({ id: login, label: login })),
          ]}
          placeholder={missing ? bot + ' (removed)' : 'No score required'}
          disabled={disabled || waiting}
          onChange={(value) => {
            setSubmitted(false);
            setBot(value);
          }}
        />
      </div>
      {bot && (
        <div className="goal-field">
          Minimum score
          <ChoicePicker
            label="Minimum score"
            value={String(minimum)}
            choices={[5, 4, 3, 2, 1].map((n) => ({ id: String(n), label: n + '/5' }))}
            disabled={disabled || waiting}
            onChange={(value) => {
              setSubmitted(false);
              setMinimum(Number(value));
            }}
          />
        </div>
      )}
      <label className="goal-field">
        Round limit
        <input
          className="inp"
          type="number"
          min="1"
          max="999"
          placeholder="Unlimited"
          value={cap}
          disabled={disabled || waiting}
          onChange={(e) => {
            setSubmitted(false);
            setCap(e.target.value);
          }}
        />
      </label>
      <div className="goal-actions">
        <button
          className="btn sm"
          disabled={disabled || waiting || !!missing || (!target.includes('#') && !bot && !cap)}
          type="submit"
        >
          {waiting ? 'Saving…' : 'Save goal'}
        </button>
        {entry && (
          <button
            className="btn sm ghost"
            type="button"
            disabled={disabled || waiting}
            onClick={() => {
              setProblem('');
              setSubmitted(false);
              if (!target.includes('#')) {
                setBot('');
                setCap('');
              }
              setting.set({ target, goal: null });
            }}
          >
            {target.includes('#') ? 'Use repository goal' : 'Remove goal'}
          </button>
        )}
        {submitted && !waiting && !setting.error && !problem && <span role="status">Saved</span>}
      </div>
      {(setting.error || problem || missing) && (
        <span role="alert">
          {setting.error || problem || 'Add this bot back or choose another.'}
        </span>
      )}
    </form>
  );
}

const defaults = { score: null, cap: null };
const short = (target: string) => target.replace(/^github\.com\//, '');
export function FollowUpGoals({ profile }: { profile: Profile }) {
  const id = useId();
  const input = useId();
  const { remote } = useRemoteClient();
  const [repo, setRepo] = useState('');
  const target =
    (repo.trim().split('/').length === 2 ? 'github.com/' : '') + repo.trim().toLowerCase();
  const goals = profile.prGoals ?? {};
  const disabled = remote || !profile.prFollowUp;
  const entries = Object.entries(goals).filter(([key]) => !key.includes('#'));
  return (
    <SettingRow
      label="Follow-up goals"
      controlId={input}
      hintId={id}
      hint={
        remote
          ? 'Edit goals on your computer.'
          : 'Require a score from a listed bot on the latest commit or limit automatic rounds. Leave the limit blank for unlimited rounds.'
      }
      disabled={disabled}
      doc={{ page: 'pr-follow-up' }}
    >
      <div className="review-bots">
        {entries.length > 0 && (
          <ul aria-label="Repository goals">
            {entries.map(([key, goal]) => (
              <li key={key}>
                <button type="button" className="btn ghost sm" onClick={() => setRepo(short(key))}>
                  {short(key)}
                </button>
                <span>{describeGoal(goal)}</span>
              </li>
            ))}
          </ul>
        )}
        <input
          id={input}
          className="inp mono"
          placeholder="owner/repository"
          disabled={disabled}
          value={repo}
          onChange={(e) => setRepo(e.target.value)}
          aria-describedby={id}
        />
        {repo &&
          (!target.includes('#') && goalKeySchema.safeParse(target).success ? (
            <GoalForm
              key={target}
              target={target}
              profile={profile}
              initial={goals[target] ?? defaults}
              disabled={disabled}
            />
          ) : (
            <span>Enter owner/repository or host/owner/repository.</span>
          ))}
      </div>
    </SettingRow>
  );
}

export function PullGoal({ watch, profile }: { watch: PrWatch; profile: Profile }) {
  const { remote } = useRemoteClient();
  const repo = (new URL(watch.url).host + '/' + watch.repo).toLowerCase();
  const target = repo + '#' + watch.number;
  const initial = goalFor(profile.prGoals ?? {}, repo, watch.number) ?? defaults;
  return (
    <details className="prc-items">
      <summary>Follow-up goal · {describeGoal(initial)}</summary>
      {!remote && (
        <GoalForm
          key={JSON.stringify([target, initial, !!profile.prGoals?.[target]])}
          profile={profile}
          target={target}
          initial={initial}
          disabled={!profile.prFollowUp}
        />
      )}
    </details>
  );
}
