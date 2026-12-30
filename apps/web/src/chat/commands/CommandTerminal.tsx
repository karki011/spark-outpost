import { memo, use, useEffect, useId, useRef } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { isMcpToolName, plainOutput } from '@spark-outpost/contracts';
import { openCommandTab } from '../../terminal/dock/shell-store.ts';
import { CheckIcon, ChevronIcon, CopyIcon, TerminalIcon } from '../../ui/icons.tsx';
import { QueryWait } from '../../ui/loading/QueryWait.tsx';
import { Skeleton } from '../../ui/loading/Skeleton.tsx';
import { useCopyFeedback } from '../../ui/use-copy-feedback.ts';
import { usePlaceApi } from '../../places/PlaceScope.tsx';
import { commandOutputKey, createCommandApi } from './command-api.ts';
import { CommandDockContext } from './command-dock.ts';
import type { CommandAnswer } from './command-answers.ts';
import { commandOutcome, type CommandView } from './command-model.ts';
import { commandLine, commandTitle, commandVerb } from './command-title.ts';
import { CommandScreen } from './CommandScreen.tsx';
import { CommandWord } from './CommandStatus.tsx';
import { useCommandUi } from './command-ui.ts';
import { RowIcon } from '../rows/RowIcon.tsx';
import { HiddenText } from '../hidden/HiddenChip.tsx';
import './command-terminal.css';

const KB = 1024;

function sizeNote(command: CommandView, shown: number): string | null {
  if (command.status === 'running' || command.outputChars <= shown + KB) return null;
  const kb = (chars: number) => `${Math.max(1, Math.round(chars / KB)).toLocaleString('en-US')} KB`;
  return `Showing the last ${kb(shown)} of ${kb(command.outputChars)}.`;
}

function useTerminalUi(command: CommandView) {
  const [ui, update] = useCommandUi(command.id);
  const toggleRef = useRef<HTMLButtonElement>(null);
  const refocus = useRef(ui.focused);
  useEffect(() => {
    if (refocus.current && document.activeElement === document.body) toggleRef.current?.focus();
  }, []);
  const open =
    ui.open ??
    (command.status === 'interrupted' ||
      (command.status === 'failed' && (command.outputChars > 0 || Boolean(command.output))));
  return {
    open,
    tall: ui.tall,
    toggleRef,
    touch: () => {
      if (ui.open === null) update({ open });
    },
    toggle: () => update({ open: !open }),
    setTall: (tall: boolean) => update({ open, tall }),
    focus: (focused: boolean) => update({ focused }),
  };
}

function CommandTitle({ command }: { command: CommandView }) {
  const verb = commandVerb(command, command.status === 'running');
  return (
    <span className="trow-text">
      {verb && (
        <>
          <span className="trow-verb">{verb}</span>{' '}
        </>
      )}
      <span className="trow-name">
        <HiddenText text={commandTitle(command)} inert />
      </span>
    </span>
  );
}

interface CommandTerminalProps {
  command: CommandView;
  waiting?: boolean;
  answer?: CommandAnswer | null;
}

function sameTerminal(before: CommandTerminalProps, after: CommandTerminalProps): boolean {
  const [was, now] = [before.command, after.command];
  return (
    before.waiting === after.waiting &&
    before.answer?.line === after.answer?.line &&
    was.id === now.id &&
    was.description === now.description &&
    was.runId === now.runId &&
    was.status === now.status &&
    was.output === now.output &&
    was.appended === now.appended &&
    was.epoch === now.epoch &&
    was.exitCode === now.exitCode &&
    was.finishedAt === now.finishedAt &&
    was.outputChars === now.outputChars
  );
}

export const CommandTerminal = memo(function CommandTerminal({
  command,
  waiting = false,
  answer = null,
}: CommandTerminalProps) {
  const bodyId = useId();
  const tool = isMcpToolName(command.command);
  const dockChatId = use(CommandDockContext);
  const { open, tall, toggleRef, touch, toggle, setTall, focus } = useTerminalUi(command);
  const { state: copyState, copy } = useCopyFeedback();
  const queryClient = useQueryClient();
  const commandApi = usePlaceApi(createCommandApi);
  const running = command.status === 'running';
  const saved = {
    queryKey: commandOutputKey(command.runId, command.id, running),
    queryFn: () => commandApi.output(command.runId, command.id),
    staleTime: running ? 0 : Infinity,
  };
  const loaded = useQuery({ ...saved, enabled: open && command.output === null });
  const text = command.output ?? loaded.data?.output ?? null;
  const copied = copyState === 'copied';
  const copyOutput = () => {
    touch();
    if (text !== null) copy(plainOutput(text));
    else void queryClient.fetchQuery(saved).then((result) => copy(plainOutput(result.output)));
  };
  const awaitsEnd = running && !command.live && !text;
  const note = sizeNote(command, text?.length ?? 0);

  return (
    <section
      className={`run-cmd ${command.status}${open ? ' open' : ''}`}
      aria-label={tool ? `Tool: ${commandTitle(command)}` : `Command: ${command.command}`}
      data-command={command.id}
    >
      <div className="run-cmd-head">
        <button
          type="button"
          ref={toggleRef}
          className="run-cmd-toggle trow"
          aria-expanded={open}
          aria-controls={bodyId}
          title={command.cwd ? `${command.command}\n${command.cwd}` : command.command}
          onClick={toggle}
          onFocus={() => focus(true)}
          onBlur={(event) => {
            if (event.relatedTarget) focus(false);
          }}
        >
          <RowIcon name={tool ? 'other' : 'run'} />
          <CommandTitle command={command} />
          <span className="trow-end run-cmd-state">
            <CommandWord command={command} waiting={waiting} denied={answer?.denied ?? false} />
            <ChevronIcon />
          </span>
        </button>
      </div>
      <span className="sr-only" role="status">
        {running ? commandLine(command, true).slice(0, 120) : commandOutcome(command)}
      </span>
      <div className="run-cmd-body" id={bodyId} hidden={!open}>
        {open && (
          <div className="run-cmd-tools">
            <span className="run-cmd-label">{tool ? 'Tool result' : 'Terminal'}</span>
            {!awaitsEnd && (
              <button
                type="button"
                className="icon-btn run-cmd-size"
                aria-pressed={tall}
                aria-label="Taller output"
                title={tall ? 'Shorter' : 'Taller'}
                onClick={() => setTall(!tall)}
              >
                <svg width="14" height="14" viewBox="0 0 14 14" aria-hidden="true">
                  <path
                    d={
                      tall
                        ? 'M3.5 5 7 1.8 10.5 5M3.5 9 7 12.2 10.5 9'
                        : 'M3.5 4 7 7.2 10.5 4M3.5 8 7 11.2 10.5 8'
                    }
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="1.4"
                  />
                </svg>
              </button>
            )}
            {dockChatId && !tool && (
              <button
                type="button"
                className="icon-btn run-cmd-dock"
                aria-label="Open in terminal"
                title="Open in terminal"
                onClick={() => {
                  touch();
                  openCommandTab(dockChatId, command.runId, command.id);
                }}
              >
                <TerminalIcon />
              </button>
            )}
            <button
              type="button"
              className="icon-btn run-cmd-copy"
              aria-label={copied ? 'Copied' : 'Copy output'}
              title={copied ? 'Copied' : 'Copy output'}
              disabled={awaitsEnd}
              onClick={copyOutput}
            >
              {copied ? <CheckIcon className="run-cmd-ok" /> : <CopyIcon />}
            </button>
          </div>
        )}
        {open && !tool && (
          <pre className="run-cmd-cmd">
            <span aria-hidden="true">$ </span>
            <HiddenText text={command.command} />
          </pre>
        )}
        {open && awaitsEnd && (
          <p className="run-cmd-note">
            {tool
              ? 'Results appear when the tool finishes.'
              : 'Output shows when the command ends.'}
          </p>
        )}
        {open && !awaitsEnd && text === null && (
          <div className="run-cmd-wait-load">
            <QueryWait query={loaded} what="the command output">
              <Skeleton label="Loading the command output" rows={3} />
            </QueryWait>
          </div>
        )}
        {open && !awaitsEnd && text === '' && command.status !== 'interrupted' && !running && (
          <p className="run-cmd-note">
            {tool ? 'No result was captured for this tool call.' : 'No output.'}
          </p>
        )}
        {open && !awaitsEnd && text !== null && (text !== '' || running) && (
          <CommandScreen
            text={text}
            appended={command.output === null ? text.length : command.appended}
            epoch={command.epoch}
            tall={tall}
            fit={!running}
            onTouched={touch}
          />
        )}
        {open && command.status === 'interrupted' && (
          <p className="run-cmd-note">
            {text
              ? 'Interrupted before it finished. This is what was captured.'
              : 'Interrupted before it finished. No output was captured.'}
          </p>
        )}
        {open && note && <p className="run-cmd-note">{note}</p>}
        {open && answer && <p className="run-cmd-note run-cmd-answer">{answer.line}</p>}
      </div>
    </section>
  );
}, sameTerminal);
