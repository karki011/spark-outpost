import './spark-action-card.css';
import { DatabaseWriteFacts } from './DatabaseWriteFacts.tsx';
import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { setupKey } from '../../api/setup.ts';
import { useRemoteClient } from '../../phone/use-remote-client.ts';
import { ThreadProviders } from './ThreadProviders.tsx';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import {
  ARTIFACT_KIND_LABELS,
  REMEMBER_PROVIDERS,
  conditionLabels,
  editableFields,
  holdsToConfirm,
  repoSizeText,
  serviceNowAsksAlways,
  sparkActionQuestion,
  ticketSourceNames,
  type Approval,
  type ApprovalDecidedValue,
  type ApprovalOption,
  type SparkAction,
} from '@spark-outpost/contracts';
import { approvalsApi } from '../../api/approvals.ts';
import { useAssistantSpeaker } from '../../api/assistant-identity.ts';
import { formatBytes } from '../../api/attachments.ts';
import { ClockIcon, WarnIcon } from '../../ui/icons.tsx';
import { HoldToConfirm } from '../../ui/HoldToConfirm.tsx';
import { approvalAnchor } from '../../crew/conversation-crew.ts';
import { isAllow } from './approval-outcome.ts';
import { ObservedNote } from './ObservedNote.tsx';
import { HandoffFacts, SignInFacts } from './SignInFacts.tsx';
import { MacFacts, macByline, macNote } from './MacFacts.tsx';
import { CalendarFacts, calendarByline, calendarNote } from './CalendarFacts.tsx';
import { AtlassianFacts, atlassianByline, atlassianNote } from './AtlassianFacts.tsx';
import { ServiceNowFacts, serviceNowByline, serviceNowNote } from './ServiceNowFacts.tsx';
import { SiteFacts } from './SiteFacts.tsx';
import { SparkJobFacts } from './SparkJobFacts.tsx';
import {
  ThreadsPlanFacts,
  threadsByline,
  threadsNote,
  threadsPlanEdits,
  useThreadsPlanDraft,
} from './ThreadsPlanFacts.tsx';
import { siteByline, siteNote } from './site-card-text.ts';
import { PrFollowUpFacts, PrRoundFacts } from './PrFollowUpFacts.tsx';
import { McpActionFacts } from '../../settings/mcp/McpActionFacts.tsx';
import { TeammateFacts } from '../../teammates/TeammateFacts.tsx';
import { useCardPlace } from './use-card-place.ts';
import { AnswerOnMac, StepUpLine } from './AnswerOnMac.tsx';
import { draftOf, editsOf, Fields } from './SparkActionFields.tsx';
import { RulesEditFacts, rulesByline, rulesNote } from './RulesEditFacts.tsx';
import { CrewEditFacts, crewByline, crewNote } from './CrewEditFacts.tsx';
import { WorkflowControlFacts } from './WorkflowControlFacts.tsx';
import { PluginEditFacts, pluginsByline, pluginsNote } from './PluginEditFacts.tsx';
import { Button } from '../../ui/Button.tsx';
import { SetupFacts } from '../../setup-drafts/SetupFacts.tsx';

function Fact({ label, children }: { label: string; children: ReactNode }) {
  return (
    <>
      <dt>{label}</dt>
      <dd>{children}</dd>
    </>
  );
}

function TicketLink({ ticket }: { ticket: { key: string; title: string; url: string | null } }) {
  const text = `${ticket.key} · ${ticket.title}`;
  return ticket.url ? (
    <a href={ticket.url} target="_blank" rel="noreferrer">
      {text}
    </a>
  ) : (
    <span>{text}</span>
  );
}

function Facts({ action }: { action: SparkAction }) {
  switch (action.action) {
    case 'create_ticket':
      return (
        <dl className="sac-facts">
          <Fact label="Where">
            {ticketSourceNames[action.source]} · {action.project}
          </Fact>
          <Fact label="Assignee">{action.assignToMe ? 'You' : 'Nobody'}</Fact>
          {action.parent && <Fact label="Parent">{action.parent}</Fact>}
          {action.team && <Fact label="Team">{action.team.name ?? action.team.id}</Fact>}
          {action.fields.map((field) => (
            <Fact key={field.id} label={field.name}>
              {field.shown}
            </Fact>
          ))}
        </dl>
      );
    case 'comment_ticket':
      return (
        <dl className="sac-facts">
          <Fact label="Ticket">
            <TicketLink ticket={action.ticket} />
          </Fact>
        </dl>
      );
    case 'transition_ticket':
      return (
        <dl className="sac-facts">
          <Fact label="Ticket">
            <TicketLink ticket={action.ticket} />
          </Fact>
          <Fact label="Now">{action.from}</Fact>
        </dl>
      );
    case 'assign_ticket':
      return (
        <dl className="sac-facts">
          <Fact label="Ticket">
            <TicketLink ticket={action.ticket} />
          </Fact>
          <Fact label="Now">{action.currentAssignee ?? 'Unassigned'}</Fact>
          <Fact label="After">{action.to === 'me' ? 'You' : 'Unassigned'}</Fact>
        </dl>
      );
    case 'pr_check':
      if (action.plan.timing.kind !== 'until') return <p>{action.preview}</p>;
      return (
        <div className="sac-follow">
          <span className="follow-label">
            <ClockIcon />
            {conditionLabels[action.plan.timing.condition]}
          </span>
          <div>
            {action.repo} #{action.number} · <code>{action.plan.head.slice(0, 7)}</code>
          </div>
          <div>Report once in this chat{action.plan.lookout ? ' and Lookout' : ''}, then stop.</div>
          {action.preview.startsWith('Replace the current follow-up.') && (
            <strong>Replaces your current follow-up.</strong>
          )}
        </div>
      );
    case 'pr_follow_up_round':
      return <PrRoundFacts action={action} />;
    case 'create_teammate':
    case 'update_teammate':
    case 'delete_teammate':
      return <TeammateFacts action={action} />;
    case 'prepare_setup':
      return <SetupFacts action={action} />;
    case 'db_write':
      return <DatabaseWriteFacts action={action} />;
    case 'save_map_note':
      return (
        <dl className="sac-facts">
          <Fact label="Camp">{action.project}</Fact>
          <Fact label="Area">{action.area}</Fact>
          <Fact label="Explanation">{action.text}</Fact>
          <Fact label="Cites">
            {action.sources
              .map((source) => `${source.path} ${source.startLine}-${source.endLine}`)
              .join(', ')}
          </Fact>
        </dl>
      );
    case 'add_mcp_server':
    case 'update_mcp_server':
    case 'switch_mcp_server':
    case 'remove_mcp_server':
      return <McpActionFacts action={action} />;
    case 'read_page':
    case 'open_page':
    case 'act_page':
      return <SiteFacts action={action} />;
    case 'browser_sign_in':
      return <SignInFacts action={action} />;
    case 'browser_handoff':
      return <HandoffFacts action={action} />;
    case 'mac_use_app':
    case 'mac_act':
    case 'mac_draft':
    case 'mac_press':
      return <MacFacts action={action} />;
    case 'calendar_read':
    case 'calendar_edit':
      return <CalendarFacts action={action} />;
    case 'atlassian_read':
    case 'jira_edit':
    case 'confluence_edit':
      return <AtlassianFacts action={action} />;
    case 'servicenow_read':
    case 'servicenow_edit':
      return <ServiceNowFacts action={action} />;
    case 'send_to_chat':
      return (
        <dl className="sac-facts">
          <Fact label="To">{action.to.title}</Fact>
          <Fact label="Message">{action.message}</Fact>
          <Fact label="Reply">{action.reply ? 'Asked for' : 'Not asked for'}</Fact>
        </dl>
      );
    case 'rules_edit':
      return <RulesEditFacts action={action} />;
    case 'plugins_edit':
      return <PluginEditFacts action={action} />;
    case 'crew_edit':
      return <CrewEditFacts action={action} />;
    case 'workflow_control':
      return <WorkflowControlFacts action={action} />;
    case 'link_repo':
      return (
        <dl className="sac-facts">
          <Fact label="Folder">{action.displayPath}</Fact>
          {action.origin && <Fact label="Origin">{action.origin}</Fact>}
          <Fact label="Camp">
            {action.projectId ? 'Already a Spark camp' : 'Spark adds it as a camp'}
          </Fact>
        </dl>
      );
    case 'github_read':
      return (
        <dl className="sac-facts">
          <Fact label="What">{action.what}</Fact>
          {action.repo && <Fact label="Repository">{action.repo}</Fact>}
        </dl>
      );
    case 'clone_repo':
      return (
        <dl className="sac-facts">
          <Fact label="Repository">{action.repo}</Fact>
          <Fact label="Into">{action.displayPath}</Fact>
          {action.sizeKb !== null && <Fact label="Size">{repoSizeText(action.sizeKb)}</Fact>}
        </dl>
      );
    case 'publish_artifact':
      return (
        <dl className="sac-facts">
          <Fact label="Artifact">{action.title}</Fact>
          <Fact label="Kind">
            {ARTIFACT_KIND_LABELS[action.kind]}, version {action.version}
          </Fact>
          <Fact label="Size">{formatBytes(action.bytes)}</Fact>
        </dl>
      );
    case 'share_artifact':
      return (
        <dl className="sac-facts">
          <Fact label="Artifact">
            {action.title}, version {action.version}
          </Fact>
          <Fact label="Shared on">{action.host}</Fact>
          <Fact label="Who can open it">
            {action.passcode ? 'Anyone with the link and the passcode' : 'Anyone with the link'}
          </Fact>
          <Fact label="Ends after">{action.expiresInDays === 1 ? '1 day' : '7 days'}</Fact>
        </dl>
      );
    case 'open_pr':
    case 'pr_follow_up':
    case 'start_threads':
      return null;
    case 'settle_thread':
      return (
        <dl className="sac-facts">
          <Fact label="Why">{action.reason}</Fact>
        </dl>
      );
    case 'ask_spark':
      return <SparkJobFacts action={action} />;
  }
}

function byline(action: SparkAction, agent: string, secretFiles?: readonly string[]): string {
  const site = siteByline(action, agent, secretFiles);
  if (site) return site;
  const mac =
    macByline(action, agent) ??
    calendarByline(action, agent) ??
    atlassianByline(action, agent) ??
    serviceNowByline(action, agent) ??
    threadsByline(action, agent) ??
    rulesByline(action) ??
    crewByline(action) ??
    pluginsByline(action);
  if (mac) return mac;
  if (action.action === 'pr_follow_up') {
    return 'Spark fixed the PR feedback in this chat. Confirm to push and reply on GitHub.';
  }
  return `${agent} asks Spark to do this for you.`;
}

function confirmNote(action: SparkAction, secretFiles?: readonly string[]): string {
  if (action.action === 'pr_check')
    return 'A new commit, merge or closure ends this follow-up. No changes will be made to GitHub.';
  const site = siteNote(action, secretFiles);
  if (site) return site;
  const mac =
    macNote(action) ??
    calendarNote(action) ??
    atlassianNote(action) ??
    serviceNowNote(action) ??
    threadsNote(action) ??
    rulesNote(action) ??
    crewNote(action) ??
    pluginsNote(action);
  if (mac) return mac;
  if (action.action === 'link_repo' && action.campOnly) {
    return 'Spark adds the folder as a camp. It is linked to no chat.';
  }
  if (action.action === 'clone_repo' && action.campOnly) {
    return 'Spark clones it with your GitHub sign-in and adds it as a camp. It is linked to no chat. Its hooks don’t run.';
  }
  if (action.action === 'link_repo') {
    return 'The agent can then read and change files there, as in the chat’s other repos. It applies from your next message.';
  }
  if (action.action === 'clone_repo') {
    return 'Spark clones it with your GitHub sign-in, adds it as a camp and links it to this chat from your next message. Its hooks don’t run.';
  }
  if (action.action === 'github_read') {
    return action.repo
      ? 'Spark makes a shallow copy the agent reads now, deleted with this chat. What it reads goes to its model provider and is treated as untrusted. Allowing covers this repo for the rest of this chat.'
      : 'Spark searches your repos with your GitHub sign-in. The names go to the agent’s model provider. Allowing covers searching for the rest of this chat.';
  }
  if (action.action === 'pr_follow_up') {
    return 'Nothing is pushed or posted until you confirm. Uncheck anything to leave it out; a fix reply needs the push.';
  }
  if (editableFields(action.action).length === 0) {
    return 'Nothing happens until you confirm. Spark does it as soon as you confirm, even after the agent has finished.';
  }
  return 'Nothing happens until you confirm. You can edit it first. Spark does it as soon as you confirm, even after the agent has finished.';
}

function takeover(action: SparkAction): string | null {
  if (action.action !== 'assign_ticket' || action.to !== 'me' || !action.currentAssignee) {
    return null;
  }
  return `${action.ticket.key} is assigned to ${action.currentAssignee}. Confirming takes it over.`;
}

function holdLabel(action: SparkAction): string {
  if (action.action !== 'plugins_edit') return 'Hold to allow once';
  return action.enabled ? 'Hold to turn on' : 'Hold to turn off';
}

export function SparkActionCard({
  approval,
  agent,
  anchored = true,
  onDecided,
}: {
  approval: Approval;
  agent: string;
  anchored?: boolean;
  onDecided: (decided: ApprovalDecidedValue) => void;
}) {
  const action = approval.payload.sparkAction!;
  const headingId = useId();
  const fromAssistant = action.action === 'ask_spark';
  const speaker = useAssistantSpeaker(fromAssistant);
  const question = fromAssistant ? `${speaker} wants to:` : sparkActionQuestion(action);
  const [draft, setDraft] = useState(() => draftOf(action));
  const plan = useThreadsPlanDraft();
  const client = useQueryClient();
  const { remote } = useRemoteClient();
  const place = useCardPlace(approval);
  const decide = useMutation({
    mutationFn: async (optionId: string) => {
      const allowing = approval.options.some(
        (option) => option.optionId === optionId && isAllow(option),
      );
      const edits = allowing
        ? { ...editsOf(action, draft), ...threadsPlanEdits(action, plan.edits) }
        : {};
      await place.confirm();
      return approvalsApi.decide(approval.id, {
        optionId,
        scope: 'once',
        payloadHash: approval.payloadHash,
        ...(Object.keys(edits).length > 0 ? { edits } : {}),
      });
    },
    onSuccess: (value, id) => {
      if (id === REMEMBER_PROVIDERS) void client.invalidateQueries({ queryKey: setupKey });
      onDecided(value);
    },
  });
  const confirmRef = useRef<HTMLButtonElement>(null);
  const callerSees = serviceNowAsksAlways(action);
  const requested = approval.payload.sparkRequested === true && !callerSees;
  useEffect(() => {
    if (!requested) return;
    const active = document.activeElement;
    if (active && active !== document.body) return;
    confirmRef.current?.focus();
  }, [requested]);
  const warning = takeover(action);
  const secretFiles = approval.payload.secretSend;
  const holdOption = holdsToConfirm(approval.payload) ? approval.options.find(isAllow) : undefined;
  const blankTitle = editableFields(action.action).includes('title') && !draft.title.trim();
  const shown = approval.options.filter(
    (option) => option !== holdOption && !(remote && option.optionId === REMEMBER_PROVIDERS),
  );
  const primary = shown.find(isAllow);
  const toneOf = (option: ApprovalOption) =>
    option === primary ? 'soft' : isAllow(option) ? 'line' : 'ghost';
  const answerButtons = shown.map((option) => (
    <Button
      key={option.optionId}
      ref={option === primary ? confirmRef : undefined}
      tone={toneOf(option)}
      small
      className={isAllow(option) ? undefined : 'deny'}
      disabled={decide.isPending || (isAllow(option) && blankTitle)}
      onClick={() => decide.mutate(option.optionId)}
    >
      {option.name}
    </Button>
  ));
  if (action.action === 'start_threads') {
    answerButtons.splice(
      shown.filter(isAllow).length,
      0,
      <Button
        key="edit"
        tone="ghost"
        small
        aria-pressed={plan.editing}
        disabled={decide.isPending}
        onClick={plan.toggleEditing}
      >
        Edit
      </Button>,
    );
  }
  return (
    <div
      className={callerSees ? 'appr sac sac-caller' : 'appr sac'}
      role="group"
      aria-labelledby={headingId}
      id={anchored ? approvalAnchor(approval.id) : undefined}
    >
      <div className="appr-h">
        <span className="ic" aria-hidden="true">
          {callerSees ? <WarnIcon /> : <i className="appr-dia" />}
        </span>
        <span id={headingId}>
          <b>{secretFiles ? 'Send a secret value?' : question}</b>{' '}
          {byline(action, agent, secretFiles)}
        </span>
      </div>
      <Facts action={action} />
      {action.action === 'start_threads' && (
        <>
          <ThreadProviders action={action} options={shown} />
          <ThreadsPlanFacts action={action} plan={plan} disabled={decide.isPending} />
        </>
      )}
      {action.action === 'pr_follow_up' && (
        <PrFollowUpFacts
          action={action}
          skip={draft.skip}
          disabled={decide.isPending}
          onSkip={(skip) => setDraft({ ...draft, skip })}
        />
      )}
      <Fields action={action} draft={draft} onChange={setDraft} disabled={decide.isPending} />
      {warning && <p className="appr-reason">{warning}</p>}
      <ObservedNote observed={approval.payload.observed} />
      <p className="sac-note">{confirmNote(action, secretFiles)}</p>
      <StepUpLine place={place} />
      {place.onMac ? (
        <AnswerOnMac reason={place.onMac} />
      ) : (
        <div className="appr-acts">
          {holdOption ? (
            <HoldToConfirm
              label={holdLabel(action)}
              hint="Hold 1.5 seconds, with the mouse or Space."
              holdingHint="Keep holding. Let go now to cancel."
              releasedHint={
                action.action === 'plugins_edit'
                  ? 'Released early. Nothing changed.'
                  : 'Released early. Nothing was sent.'
              }
              disabled={decide.isPending}
              onConfirm={() => decide.mutate(holdOption.optionId)}
              adornment={answerButtons}
            />
          ) : (
            answerButtons
          )}
        </div>
      )}
      {decide.isError && (
        <p className="appr-err" role="alert">
          {decide.error.message}
        </p>
      )}
    </div>
  );
}
