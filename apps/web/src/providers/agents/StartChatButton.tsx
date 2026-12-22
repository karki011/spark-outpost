import { useMutation } from '@tanstack/react-query';
import { installError } from './use-agent-installs.ts';

export type StartAgentChat = (agentId: string) => void | Promise<void>;

interface StartChatButtonProps {
  agentId: string;
  onStartChat: StartAgentChat;
}

export function StartChatButton({ agentId, onStartChat }: StartChatButtonProps) {
  const start = useMutation({ mutationFn: async () => onStartChat(agentId) });
  return (
    <>
      {start.error && (
        <span className="agent-error" role="alert">
          The chat didn’t start. {installError(start.error)}
        </span>
      )}
      <button
        type="button"
        className="btn primary sm"
        disabled={start.isPending}
        onClick={() => start.mutate()}
      >
        {start.isPending ? 'Starting…' : 'Start a chat'}
      </button>
    </>
  );
}
