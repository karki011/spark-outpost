import { useId, type KeyboardEvent, type ReactNode } from 'react';
import {
  friendlyStep,
  holdsToConfirm,
  isCheckApproval,
  isWebToolTitle,
  parseMcpTool,
  UNPLACED_WRITE_REASON,
  type Approval,
  type ApprovalDecidedValue,
  type Project,
} from '@spark-outpost/contracts';
import { HoldToConfirm } from '../../ui/HoldToConfirm.tsx';
import { WarnIcon } from '../../ui/icons.tsx';
import { approvalAnchor } from '../../crew/conversation-crew.ts';
import { Breakout } from '../breakout/Breakout.tsx';
import { CardPlan } from '../plans/CardPlan.tsx';
import { useProjectBranch } from '../project/use-chat-repos.ts';
import { useApprovalDetails } from './ApprovalDetails.tsx';
import { AnswerButtons } from './AnswerButtons.tsx';
import { answerChoices } from './answer-choices.ts';
import { cardTitle } from './approval-title.ts';
import { ApprovalTitle } from './ApprovalTitle.tsx';
import { askerName } from './ask-reason.ts';
import { cardKeyAction, keyTarget } from './card-keys.ts';
import { CommandPreview } from './CommandPreview.tsx';
import { DiffCount, DiffFigure, DiffView } from './DiffView.tsx';
import './approval-calm.css';
import { ObservedNote } from './ObservedNote.tsx';
import { useDiffModel } from './use-diff-model.ts';
import { useWaitingPlace } from './use-waiting-place.ts';
import { useApprovalAnswer } from './use-approval-answer.ts';
import { useArrivalFocus } from './use-arrival-focus.ts';
import { AnswerOnMac, StepUpLine } from './AnswerOnMac.tsx';

interface PendingApprovalProps {
  approval: Approval;
  agent: string;
  repo: Project | null;
  onDecided: (decided: ApprovalDecidedValue) => void;
}

const WORKTREE_SEGMENT = '/.spark/worktrees/';

function inWorktree(cwd: string | null): boolean {
  return cwd?.includes(WORKTREE_SEGMENT) ?? false;
}

function displayCwd(cwd: string | null, repo: Project | null): string | null {
  if (!cwd) return repo?.displayPath ?? null;
  if (repo && (cwd === repo.rootPath || cwd.startsWith(`${repo.rootPath}/`))) {
    return `${repo.displayPath}${cwd.slice(repo.rootPath.length)}`;
  }
  return cwd;
}

function fullPath(approval: Approval, shown: string): string | undefined {
  const index = approval.payload.paths.indexOf(shown);
  return index < 0 ? undefined : approval.payload.fullPaths?.[index];
}

function listed(files: readonly string[]): string {
  return files.join(', ');
}

function requestLine(approval: Approval, agent: string): string | null {
  const { payload } = approval;
  if (payload.plan) return `${agent} wrote a plan and wants to start building.`;
  if (isCheckApproval(approval)) return 'Jev wants to run a camp check.';
  if (payload.destroy)
    return agent + ' wants to delete cloud resources. ' + payload.destroy.join(' • ');
  if (payload.forcePush) return `${agent} wants to rewrite history on the remote.`;
  if (payload.secretSend) {
    return `${agent} wants to send something that holds a value from ${listed(payload.secretSend)}.`;
  }
  if (payload.gitControl) return `${agent} wants to change ${listed(payload.gitControl)}.`;
  if (payload.instructionFiles) {
    return `${agent} wants to change ${listed(payload.instructionFiles)}, which steer every agent in this camp.`;
  }
  return payload.subagent ? `Asked by ${agent}.` : null;
}

function otherSubject(approval: Approval): string | null {
  if (approval.kind === 'execute' || approval.kind === 'edit' || approval.payload.plan) return null;
  if (parseMcpTool(approval.title)) return null;
  return isWebToolTitle(approval.title) ? approval.title : friendlyStep(approval.title);
}

function releasedHint(approval: Approval): string {
  if (approval.payload.destroy) return 'Released early. Nothing was deleted.';
  if (approval.payload.gitControl) return 'Released early. Nothing was changed.';
  if (approval.payload.forcePush) return 'Released early. Nothing was pushed.';
  return 'Released early. Nothing was sent.';
}

function cautionText(reason: string): string {
  if (reason === UNPLACED_WRITE_REASON) return `${reason}.`;
  return `${reason}, whatever your permissions.`;
}

function CautionLine({ children }: { children: ReactNode }) {
  return (
    <p className="appr-reason appr-caution">
      <WarnIcon />
      <span>{children}</span>
    </p>
  );
}

function EditDiffs({ approval, single }: { approval: Approval; single: boolean }) {
  const { diffs, paths } = approval.payload;
  if (diffs.length === 0) {
    return (
      <ul className="appr-paths">
        {paths.map((path) => (
          <li key={path}>
            <code title={fullPath(approval, path)}>{path}</code>
          </li>
        ))}
      </ul>
    );
  }
  if (single) return null;
  return diffs.map((diff) => (
    <DiffView key={diff.path} diff={diff} fullPath={fullPath(approval, diff.path)} />
  ));
}

export function PendingApproval({ approval, agent, repo, onDecided }: PendingApprovalProps) {
  const headingId = useId();
  const waitingId = useId();
  const titleRef = useArrivalFocus<HTMLDivElement>();
  const place = useWaitingPlace(approval.id);
  const checkoutBranch = useProjectBranch(repo?.id ?? null);
  const branch = inWorktree(approval.payload.cwd) ? null : checkoutBranch;
  const { where, busy, answer, error } = useApprovalAnswer(approval, onDecided);
  const held = holdsToConfirm(approval.payload);
  const holdOption = held ? approval.options.find((option) => option.kind === 'allow_once') : null;
  const choices = answerChoices(approval);
  const { allow, deny } = choices;
  const command = approval.payload.command;
  const title = cardTitle(approval);
  const preview = command !== null && title.code !== command ? command : null;
  const caution = held || approval.reason !== null;
  const plan = approval.payload.plan ?? null;
  const subjectLine = otherSubject(approval);
  const isEdit = approval.kind === 'edit';
  const singleDiff =
    isEdit && approval.payload.diffs.length === 1 ? approval.payload.diffs[0]! : null;
  const singleModel = useDiffModel(singleDiff?.oldText ?? null, singleDiff?.newText ?? '');
  const asker = askerName(approval, agent);
  const request = requestLine(approval, asker);
  const details = useApprovalDetails({
    approval,
    agent,
    cwd: displayCwd(approval.payload.cwd, repo),
    branch,
  });
  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (where.onMac) return;
    const action = cardKeyAction({
      key: event.key,
      modifier: event.metaKey || event.ctrlKey || event.altKey,
      shift: event.shiftKey,
      composing: event.nativeEvent.isComposing,
      handled: event.defaultPrevented,
      target: keyTarget(event.target, event.currentTarget),
      holds: held,
    });
    const option = action === 'allow' ? allow : action === 'deny' ? deny : undefined;
    if (!option) return;
    event.preventDefault();
    event.stopPropagation();
    answer(option.optionId);
  };

  const meta = (
    <>
      {singleDiff && singleModel && <DiffCount model={singleModel} />}
      {place && <span className="appr-place">{place}</span>}
    </>
  );

  return (
    <Breakout>
      <div
        className={caution ? 'appr calm caution' : 'appr calm'}
        role="group"
        aria-labelledby={headingId}
        aria-describedby={waitingId}
        id={approvalAnchor(approval.id)}
        onKeyDown={onKeyDown}
      >
        <span id={waitingId} className="sr-only">
          Waiting for your answer.
        </span>
        <ApprovalTitle
          ref={titleRef}
          approval={approval}
          title={title}
          headingId={headingId}
          meta={singleDiff || place ? meta : null}
        />
        {request && <p className="appr-sub">{request}</p>}
        {preview && <CommandPreview command={preview} />}
        {subjectLine && <CommandPreview command={subjectLine} />}
        {plan && <CardPlan plan={plan} approvalId={approval.id} />}
        {singleDiff && (
          <DiffFigure
            diff={singleDiff}
            fullPath={fullPath(approval, singleDiff.path)}
            model={singleModel}
            counted
          />
        )}
        {isEdit && <EditDiffs approval={approval} single={singleDiff !== null} />}
        {approval.payload.truncated && <p>The diff was cut to 64 KB.</p>}
        {approval.reason !== null && <CautionLine>{cautionText(approval.reason)}</CautionLine>}
        <ObservedNote observed={approval.payload.observed} sendsTo={approval.payload.sendsTo} />
        {approval.payload.gitControl && (
          <CautionLine>
            Git runs hooks and settings from .git on every commit, outside Spark&apos;s control and
            approvals. Allow this once only if you have read the change.
          </CautionLine>
        )}
        <StepUpLine place={where} />
        {where.onMac && <AnswerOnMac reason={where.onMac} />}
        {holdOption && !where.onMac && (
          <HoldToConfirm
            label={
              approval.payload.destroy
                ? 'Hold to delete'
                : approval.payload.forcePush
                  ? 'Hold to force push'
                  : 'Hold to allow once'
            }
            hint="Press and hold for 1.5 seconds, with the mouse or Space."
            holdingHint="Keep holding. Let go now to cancel."
            releasedHint={releasedHint(approval)}
            disabled={busy}
            onConfirm={() => answer(holdOption.optionId)}
          />
        )}
        <div className="appr-acts">
          {!where.onMac && (
            <AnswerButtons choices={choices} busy={busy} keys size="xs" onAnswer={answer} />
          )}
          {details.toggle}
        </div>
        {details.panel}
        {error && (
          <p className="appr-err" role="alert">
            {error.message}
          </p>
        )}
      </div>
    </Breakout>
  );
}
