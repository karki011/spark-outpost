import './composer.css';
import './composer/composer-popovers.css';
import './project/project.css';
import { restoreFailedDraft, useChatDraft } from './composer/use-chat-draft.ts';
import { useCallback, useId, useRef, useState, type KeyboardEvent } from 'react';
import {
  DEFAULT_BUSY_ENTER,
  type AgentCommand,
  type BusyEnterAction,
  type RepoDefinition,
} from '@spark-outpost/contracts';
import { useQuery } from '@tanstack/react-query';
import { CAPABILITIES_STALE_MS, capabilitiesQuery } from '../api/client.ts';
import { usePopover } from '../ui/use-popover.ts';
import { AttachmentChips } from './attachments/AttachmentChips.tsx';
import { pasteContext } from './attachments/paste-context.ts';
import { ContextRing } from './composer/ContextRing.tsx';
import { ModelPicker } from './composer/ModelPicker.tsx';
import { SecretWarning } from '../ui/SecretWarning.tsx';
import { useSecretGuard } from '../ui/use-secret-guard.ts';
import { typedCommandNote, parseSlash, type ClientCommandName } from './composer/slash.ts';
import { outgoingText, runClientCommand } from './composer/client-commands.ts';
import { usePromptHistory } from './composer/use-prompt-history.ts';
import { SlashMenu } from './composer/SlashMenu.tsx';
import { ToolsPanel } from './tools/ToolsPanel.tsx';
import { usePickerCommand } from './composer/use-picker-command.ts';
import { useSlash, useSlashContext } from './composer/use-slash.ts';
import { usePluginCommands } from './composer/use-plugin-commands.ts';
import { useDraftRequests } from './composer/use-draft-requests.ts';
import { useUnsentWork } from './composer/unsent-work.ts';
import { PlusMenu } from './composer/PlusMenu.tsx';
import { SendButton } from './composer/SendButton.tsx';
import { ComposerShell, composerRows } from './composer/ComposerShell.tsx';
import { MicButton } from '../voice/MicButton.tsx';
import { PolishButton } from './composer/polish/PolishButton.tsx';
import { useSuggestion } from './composer/suggest/use-suggestion.ts';
import { ComposerNotices } from './composer/ComposerNotices.tsx';
import { useDictationDraft } from '../voice/use-dictation-draft.ts';
import { useSendAfterDictation } from '../voice/use-send-after-dictation.ts';
import { useVoicePressTarget } from '../voice/press-target.ts';
import { useChatPane, usePaneFocused } from './split/chat-pane.ts';
import {
  composerHint,
  composerPlaceholder,
  focusMovesToSlashMenu,
} from './composer/composer-hint.ts';
import { SparkSuggestion } from '../teammates/SparkSuggestion.tsx';
import { useMentionSparks } from '../teammates/use-mention-sparks.ts';
import { ContextBar } from './project/ContextBar.tsx';
import { useMentionWorkflows } from '../crew-flows/use-mention-workflows.ts';
import { MentionPicker } from './project/MentionPicker.tsx';
import { RepoFilePicker } from './project/RepoFilePicker.tsx';
import { useAgentConfig } from './project/use-agent-config.ts';
import { useAttachedRepoPaths, type RepoFile } from './project/use-file-search.ts';
import { useMention } from './project/use-mention.ts';
import { enterAction } from './queue/send-choice.ts';
import { useComposerBusy } from './composer/use-composer-busy.ts';
import { usePlanReply } from './plans/use-plan-reply.ts';
import { MarkdownInput } from './composer/markdown/MarkdownInput.tsx';
import { codeBlockEnter } from './composer/markdown/md-keys.ts';
import { QuoteChips } from './quotes/QuoteChips.tsx';
import { sendLabel } from './quotes/quote-text.ts';
import type { ComposerProps } from './composer/composer-props.ts';

const NO_COMMANDS: readonly AgentCommand[] = [];
const SEND_KEYS_TIP = 'Enter to send, Shift + Enter for a new line';
const NO_SKILLS: readonly RepoDefinition[] = [];

export function Composer({
  conversationId,
  repos,
  settings,
  providers,
  runs,
  usageTotals,
  busy,
  stopping = false,
  sending,
  ready = true,
  error,
  attachments,
  onSend,
  onStop,
  onQueue,
  onSendNow,
  busyEnter = DEFAULT_BUSY_ENTER,
  waitingOn = 0,
  waitingBackground: background = null,
  notice: givenNotice = null,
  above = null,
  onAudit,
  onStartFresh,
  agentCommands = NO_COMMANDS,
  agentName: givenAgentName,
  autoFocus = true,
  sessionChip = null,
  noProject: noFolder = false,
  quotes,
}: ComposerProps) {
  const crewChat = useChatPane().crewChat === true;
  const noProject = noFolder || crewChat;
  const [draft, setDraft] = useChatDraft(conversationId);
  const [repoOpen, setRepoOpen] = useState(false);
  const [formatting, setFormatting] = useState(false);
  const [modeSlot, setModeSlot] = useState<HTMLSpanElement | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const voice = useDictationDraft(draft, setDraft, conversationId, () => {
    textareaRef.current?.focus({ preventScroll: true });
  });
  useVoicePressTarget(
    voice.dictation.toggle,
    usePaneFocused() && voice.dictation.available,
    textareaRef,
  );
  const lastChoice = useRef(busyEnter);
  const secrets = useSecretGuard(draft);
  const inputId = useId();
  const repoPopover = usePopover<HTMLButtonElement, HTMLDivElement>();
  const hasRepos = repos.length > 0;
  const addFromRepo = (file: RepoFile) => attachments.addFromRepo(file.projectId, file);
  const openRepoMenu = () => {
    repoPopover.setOpen(true);
    repoPopover.anchorRef.current?.focus();
  };
  const sparks = useMentionSparks(conversationId);
  const { workflows, refresh: refreshWorkflows } = useMentionWorkflows();
  const mention = useMention({
    repos,
    sparks,
    workflows,
    onOpen: refreshWorkflows,
    draft,
    setDraft,
    textareaRef,
    onPick: addFromRepo,
  });
  const [toolsOpen, setToolsOpen] = useState(false);
  const provider = settings?.provider ?? null;
  const providerLabel = providers.find((entry) => entry.id === provider)?.name;
  const agentName = givenAgentName ?? providerLabel ?? 'Agent';
  const busyNow = useComposerBusy(conversationId, waitingOn, background, agentName, givenNotice);
  const { facts: busyFacts, notice } = busyNow;
  const capabilities = useQuery({
    ...capabilitiesQuery(provider ?? 'claude'),
    staleTime: CAPABILITIES_STALE_MS,
    enabled: provider !== null,
  });
  const picker = usePickerCommand({
    conversationId,
    capabilities: capabilities.data,
    model: settings?.model ?? null,
    agentName: providerLabel ?? 'This agent',
    notify: attachments.notify,
  });
  const canStartFresh = onStartFresh !== undefined;
  const hasSettings = settings !== null;
  const efforts = capabilities.data?.efforts;
  const agentConfig = useAgentConfig(repos[0]?.id ?? null);
  const skills = agentConfig.data?.settings.skills ? agentConfig.data.skills : NO_SKILLS;
  const pluginCommands = usePluginCommands(provider);
  const slashContext = useSlashContext({
    agentName,
    skills,
    pluginCommands,
    efforts,
    canStartFresh,
    hasSettings,
  });
  const runCommand = (command: ClientCommandName, args = '') =>
    runClientCommand(
      {
        openMcp: () => setToolsOpen(true),
        onStartFresh,
        notify: attachments.notify,
        pick: picker.run,
        setDraft,
      },
      command,
      args,
    );
  const slash = useSlash({
    draft,
    setDraft,
    textareaRef,
    agentCommands,
    context: slashContext,
    onRun: (command) => void runCommand(command),
  });
  const closeRepo = useCallback(() => {
    setRepoOpen(false);
    textareaRef.current?.focus();
  }, []);
  const attachedPaths = useAttachedRepoPaths(attachments.items);
  useDraftRequests(conversationId, setDraft, textareaRef, {
    focusRequest: quotes?.focusRequest ?? 0,
    onFiles: attachments.add,
  });

  const queueing = busy && onQueue !== undefined;
  const planReply = usePlanReply(conversationId);
  const hasText = draft.trim().length > 0;
  const quoteItems = quotes?.items ?? [];
  useUnsentWork(conversationId, hasText || attachments.items.length > 0 || quoteItems.length > 0);
  const sendName = hasText ? 'Send' : sendLabel(quoteItems.map((quote) => quote.kind));
  const [delivering, setDelivering] = useState(false);
  const sendReady =
    ready &&
    !sending &&
    !delivering &&
    (!busy || queueing) &&
    !attachments.uploading &&
    !attachments.failed;
  const hasExtras = attachments.items.length > 0 || quoteItems.length > 0;
  const canSend = sendReady && (hasText || hasExtras || voice.dictation.active);

  const outgoing = (text: string) =>
    outgoingText(
      text,
      slash.all,
      (command, args) => {
        setDraft('');
        return runCommand(command, args);
      },
      attachments.notify,
    );
  const history = usePromptHistory({
    conversationId,
    draft,
    setDraft,
    textareaRef,
    off: voice.dictation.active,
  });

  const send = async (choice: BusyEnterAction, draftText: string) => {
    if (!sendReady || !(draftText.trim() || hasExtras) || secrets.blocks(draftText)) return;
    const typed = outgoing(draftText);
    if (typed === null) return;
    const { content, annotations } = quotes?.compose(typed) ?? { content: typed, annotations: [] };
    const sentItems = [...attachments.items];
    const sentQuotes = [...quoteItems];
    history.record(draftText);
    setDraft('');
    if (queueing && onQueue) {
      const steers = choice === 'now' && onSendNow ? onSendNow : onQueue;
      const deliver = planReply.delivery(draftText, onQueue) ?? steers;
      setDelivering(true);
      try {
        await deliver(content, attachments.uploaded, annotations, parseSlash(draftText) !== null);
        for (const item of sentItems) attachments.remove(item.key);
        for (const quote of sentQuotes) quotes?.remove(quote.id);
      } catch {
        setDraft((current) => restoreFailedDraft(current, draftText));
      } finally {
        setDelivering(false);
      }
      return;
    }
    try {
      await onSend(content, attachments.uploaded, annotations);
      attachments.clear();
      quotes?.clear();
    } catch {
      setDraft((current) => restoreFailedDraft(current, draftText));
    }
  };

  const sendOrFinish = useSendAfterDictation(voice, draft, send);
  const submit = (choice: BusyEnterAction = busyEnter) => {
    lastChoice.current = choice;
    sendOrFinish(choice);
  };
  const sendAs = (choice: BusyEnterAction) => {
    submit(choice);
    textareaRef.current?.focus();
  };

  const hint = ready
    ? composerHint(attachments, queueing, busyEnter, busyFacts)
    : 'You can type while this chat opens';
  const typedNote = typedCommandNote(parseSlash(draft), slash.all, agentName);

  const suggestion = useSuggestion({
    text: voice.value,
    input: textareaRef,
    repos,
    conversationId,
    off: slash.open || mention.open || voice.dictation.active,
  });
  const onKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (history.handleKey(event)) return;
    if (slash.handleKey(event)) return;
    if (mention.handleKey(event)) return;
    if (suggestion.handleKey(event)) return;
    if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) {
      const inCode = codeBlockEnter(event, event.currentTarget);
      if (inCode === 'newline') return;
      event.preventDefault();
      submit(inCode === 'send' ? busyEnter : enterAction(event, busyEnter));
    }
  };

  return (
    <ComposerShell
      error={error}
      warning={
        <SecretWarning
          guard={secrets}
          input={textareaRef}
          onText={setDraft}
          onSendAnyway={() => submit(lastChoice.current)}
        />
      }
      above={above}
      foot={
        <>
          {ready && !noProject && (
            <ContextBar
              conversationId={conversationId}
              repos={repos}
              popover={repoPopover}
              fresh={runs.length === 0}
              suggestion={
                <SparkSuggestion
                  conversationId={conversationId}
                  sparks={sparks}
                  draft={draft}
                  onApply={(text) => {
                    setDraft(text);
                    textareaRef.current?.focus();
                  }}
                />
              }
            />
          )}
          {!crewChat && sessionChip}
          <span className="comp-foot-end">
            <ContextRing
              conversationId={conversationId}
              runs={runs}
              provider={settings?.provider ?? null}
              usageTotals={usageTotals}
              {...(onAudit ? { onAudit } : {})}
            />
            <span ref={setModeSlot} className="comp-foot-mode" />
          </span>
        </>
      }
      bar={
        <>
          <PlusMenu
            hasProject={hasRepos}
            noProject={noProject}
            onAttach={attachments.add}
            onNotice={attachments.notify}
            onAddFromRepo={() => setRepoOpen(true)}
            onAddRepo={openRepoMenu}
            chatId={conversationId}
            onAddChat={attachments.addChat}
            onTools={() => setToolsOpen(true)}
            formatting={formatting}
            onFormatting={() => {
              setFormatting((open) => !open);
              textareaRef.current?.focus();
            }}
          />
          <span
            className={!ready || attachments.items.length > 0 ? 'hint shown' : 'hint'}
            title={hint || undefined}
          >
            {hint}
          </span>
          {settings && (
            <ModelPicker
              openRequest={picker.request}
              conversationId={conversationId}
              settings={settings}
              providers={providers}
              runs={runs}
              hasRepos={hasRepos}
              chipSlot={modeSlot}
            />
          )}
          <PolishButton draft={voice.value} provider={provider} input={textareaRef} />
          <MicButton dictation={voice.dictation} />
          <SendButton
            busy={busy}
            stopping={stopping}
            label={sendName}
            tip={SEND_KEYS_TIP}
            disabled={!canSend}
            onSend={() => submit()}
            onStop={onStop}
            {...(queueing
              ? { busySend: { preferred: busyEnter, onChoice: sendAs, facts: busyFacts } }
              : {})}
          />
        </>
      }
    >
      {quotes && <QuoteChips items={quotes.items} onRemove={quotes.remove} />}
      <AttachmentChips
        items={attachments.items}
        onRemove={attachments.remove}
        onRetry={attachments.retry}
        onAllowSlackChannel={attachments.allowSlackChannel}
      />
      <ComposerNotices live={attachments.notice} more={[notice, slash.open ? null : typedNote]} />
      <label className="sr-only" htmlFor={inputId}>
        Message
      </label>
      {slash.open && (
        <SlashMenu
          listId={slash.listId}
          items={slash.items}
          active={slash.active}
          agentName={agentName}
          emptyNote={typedNote}
          onActive={slash.setActive}
          onPick={(item) => {
            slash.pick(item);
            textareaRef.current?.focus();
          }}
          onKeyDown={(event) => {
            if (slash.handleKey(event)) textareaRef.current?.focus();
          }}
        />
      )}
      {toolsOpen && (
        <ToolsPanel
          conversationId={conversationId}
          repos={repos}
          provider={provider}
          onClose={() => {
            setToolsOpen(false);
            textareaRef.current?.focus();
          }}
        />
      )}
      {mention.open && (
        <MentionPicker
          listId={mention.listId}
          left={mention.left}
          sparks={mention.sparks}
          workflows={mention.workflows}
          active={mention.active}
          showsFiles={mention.showsFiles}
          search={mention.search}
          attached={attachedPaths}
          onActive={mention.setActive}
          onPick={mention.pick}
          onPickSpark={mention.pickSpark}
          onPickWorkflow={mention.pickWorkflow}
        />
      )}
      {repoOpen && hasRepos && (
        <RepoFilePicker
          repos={repos}
          attached={attachedPaths}
          onPick={addFromRepo}
          onClose={closeRepo}
        />
      )}
      <MarkdownInput
        ref={textareaRef}
        formatting={formatting}
        ghost={suggestion.ghost}
        id={inputId}
        autoFocus={autoFocus}
        value={voice.value}
        rows={composerRows(voice.value)}
        placeholder={composerPlaceholder({
          queueing,
          planWaiting: planReply.waiting,
          preferred: busyEnter,
          busy: busyFacts,
          hasRepos,
          hasSparks: sparks.length > 0,
        })}
        {...(slash.open ? slash.inputProps : mention.inputProps)}
        onChange={(event) => {
          voice.change(event.target.value);
          slash.sync(event.target);
          mention.sync(event.target);
        }}
        onSelect={(event) => {
          slash.sync(event.currentTarget);
          mention.sync(event.currentTarget);
        }}
        onBlur={(event) => {
          if (!focusMovesToSlashMenu(event.relatedTarget)) slash.dismiss();
          mention.dismiss();
        }}
        onKeyDown={onKeyDown}
        onPaste={(event) => pasteContext(event, attachments, conversationId)}
      />
    </ComposerShell>
  );
}
