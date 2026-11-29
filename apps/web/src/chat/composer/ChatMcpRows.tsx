import type { ChatMcpServer } from '@spark-outpost/contracts';
import { SetupSwitch } from '../project/SetupCard.tsx';
import { ToolRow, type ToolFlag } from '../tools/ToolRow.tsx';
import { useToolsId } from '../tools/ToolsGroupFrame.tsx';
import {
  projectServerDetail,
  userServerDetail,
  type ChatMcpProjectServer,
  type ChatMcpUserServer,
} from './use-chat-mcp.ts';

interface ChatMcpRowsProps {
  servers: readonly ChatMcpServer[];
  busy: boolean;
  onSet(server: ChatMcpUserServer, enabled: boolean): void;
}

interface UserRowProps {
  server: ChatMcpUserServer;
  busy: boolean;
  onSet: ChatMcpRowsProps['onSet'];
}

function serverFlag(server: ChatMcpUserServer): ToolFlag | null {
  if (server.changed) return { tone: 'warn', word: 'Changed' };
  if (server.check?.ok === false) return { tone: 'bad', word: 'Failed' };
  return null;
}

function UserServerRow({ server, busy, onSet }: UserRowProps) {
  const noteId = useToolsId(`mcp-note-${server.id}`);
  return (
    <ToolRow
      name={server.name}
      note={userServerDetail(server)}
      noteId={noteId}
      flag={serverFlag(server)}
      thisChat={server.via === 'chat'}
    >
      <SetupSwitch
        label={`Use ${server.name} in this chat`}
        checked={server.enabled}
        disabled={busy}
        describedBy={noteId}
        onChange={(checked) => onSet(server, checked)}
      />
    </ToolRow>
  );
}

function projectFlag(server: ChatMcpProjectServer): ToolFlag {
  if (server.changed) return { tone: 'warn', word: 'Changed' };
  return { tone: 'quiet', word: server.enabled ? 'On' : 'Off' };
}

function ProjectServerRow({ server }: { server: ChatMcpProjectServer }) {
  return (
    <ToolRow name={server.name} note={projectServerDetail(server)} flag={projectFlag(server)} />
  );
}

export function ChatMcpRows({ servers, busy, onSet }: ChatMcpRowsProps) {
  return (
    <ul aria-label="MCP servers">
      {servers.map((server) =>
        server.kind === 'user' ? (
          <UserServerRow key={server.id} server={server} busy={busy} onSet={onSet} />
        ) : (
          <ProjectServerRow key={`${server.projectId}:${server.name}`} server={server} />
        ),
      )}
    </ul>
  );
}
