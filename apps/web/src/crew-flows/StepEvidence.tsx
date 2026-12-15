import { useState } from 'react';
import type { ConversationDetail } from '@spark-outpost/contracts';
import { CommandTerminal } from '../chat/commands/CommandTerminal.tsx';
import { runCommands, shownCommands } from '../chat/commands/command-model.ts';
import { HiddenText } from '../chat/hidden/HiddenChip.tsx';

interface EvidenceProps {
  runId: string;
  chat: Pick<ConversationDetail, 'commands' | 'activity' | 'approvals'>;
}

export function StepEvidence({ runId, chat }: EvidenceProps) {
  const [open, setOpen] = useState(false);
  const commands = runCommands(chat.commands, [runId]);
  const decisions = chat.approvals.filter(
    (card) => card.runId === runId && card.status !== 'pending',
  );
  const activity = chat.activity[runId] ?? [];
  const files = activity.flatMap((step) => step.diffs ?? []);
  const recorded = new Set(commands.map((command) => command.toolCallId));
  const tools = activity.filter(
    (step) => step.toolCallId && !step.reasoningId && !recorded.has(step.toolCallId),
  );
  if (!commands.length && !decisions.length && !files.length && !tools.length) return null;
  return (
    <details className="wf-evidence" onToggle={(event) => setOpen(event.currentTarget.open)}>
      <summary>Step activity</summary>
      {open && (
        <>
          {decisions.length > 0 && (
            <>
              <h4>Decisions</h4>
              {decisions.map((card) => (
                <p key={card.id}>
                  <HiddenText text={card.title} inert /> · {card.status}
                  {card.decidedBy && ' by ' + card.decidedBy}
                  {card.decidedAt && ' · ' + new Date(card.decidedAt).toLocaleString()}
                </p>
              ))}
            </>
          )}
          {files.length > 0 && (
            <>
              <h4>File edits</h4>
              {files.map((file, i) => (
                <p key={i}>
                  <code>{file.path}</code> +{file.added} −{file.removed}
                </p>
              ))}
            </>
          )}
          {tools.length > 0 && (
            <>
              <h4>Tools</h4>
              {tools.map((step, i) => (
                <p key={i}>
                  <HiddenText text={step.name} inert />
                </p>
              ))}
            </>
          )}
          {commands.length > 0 && (
            <>
              <h4>Commands and output</h4>
              {shownCommands(commands, [], runId).map((command) => (
                <CommandTerminal key={command.id} command={command} />
              ))}
            </>
          )}
        </>
      )}
    </details>
  );
}
