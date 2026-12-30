import { useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import type { CloudChat } from '@spark-outpost/contracts';
import { DisconnectDialog } from '../connectors/DisconnectDialog.tsx';
import { MenuItem, MenuShell, type MenuAnchor } from '../conversations/MenuShell.tsx';
import { ArchiveIcon, DotsIcon, PenIcon, RestoreIcon, TrashIcon } from '../ui/icons.tsx';
import { LOCAL_CONNECTION } from '../places/place-connection.ts';
import { apiFor } from '../places/place-queries.ts';
import { cloudChatKeys, createCloudChatsApi } from './cloud-chats-api.ts';
import { closeCloudChat } from './cloud-selection.ts';

const cloudChatsApi = apiFor(LOCAL_CONNECTION, createCloudChatsApi);

interface CloudChatMenuProps {
  chat: CloudChat;
  onRename: () => void;
}

const LOCAL_ONLY = 'This changes only the entry on this Mac. The chat stays on';

export function CloudChatMenu({ chat, onRename }: CloudChatMenuProps) {
  const client = useQueryClient();
  const [anchor, setAnchor] = useState<MenuAnchor | null>(null);
  const [deleting, setDeleting] = useState(false);
  const refresh = () => void client.invalidateQueries({ queryKey: cloudChatKeys.all });
  const archive = useMutation({
    mutationFn: (archived: boolean) => cloudChatsApi.update(chat.id, { archived }),
    onSuccess: refresh,
  });
  const remove = useMutation({
    mutationFn: () => cloudChatsApi.remove(chat.id),
    onSuccess: () => {
      closeCloudChat(chat.id);
      refresh();
    },
  });
  const close = () => {
    anchor?.focusBack?.focus();
    setAnchor(null);
  };
  return (
    <>
      <button
        type="button"
        className="icon-btn"
        aria-label={`Options for ${chat.title}`}
        aria-haspopup="menu"
        aria-expanded={anchor !== null}
        onClick={(event) => {
          const box = event.currentTarget.getBoundingClientRect();
          setAnchor({
            x: box.left,
            y: box.bottom + 4,
            above: box.top - 4,
            focusBack: event.currentTarget,
          });
        }}
      >
        <DotsIcon />
      </button>
      {anchor && (
        <MenuShell anchor={anchor} label="Cloud chat" page="main" onClose={close}>
          <MenuItem
            icon={<PenIcon />}
            label="Rename on this Mac"
            onSelect={() => {
              close();
              onRename();
            }}
          />
          <MenuItem
            icon={chat.archived ? <RestoreIcon /> : <ArchiveIcon />}
            label={chat.archived ? 'Restore' : 'Archive on this Mac'}
            title={`${LOCAL_ONLY} ${chat.sparkName}.`}
            onSelect={() => {
              close();
              archive.mutate(!chat.archived);
            }}
          />
          <MenuItem
            icon={<TrashIcon />}
            label="Delete from this Mac…"
            danger
            onSelect={() => {
              close();
              setDeleting(true);
            }}
          />
        </MenuShell>
      )}
      {deleting && (
        <DisconnectDialog
          copy={{
            title: `Delete “${chat.title}” from this Mac?`,
            text: `${LOCAL_ONLY} ${chat.sparkName}, where anyone signed in can still open it.`,
          }}
          confirmLabel="Delete"
          onCancel={() => setDeleting(false)}
          onConfirm={() => {
            setDeleting(false);
            remove.mutate();
          }}
        />
      )}
      {(archive.error ?? remove.error) && (
        <span className="ctx-unlinked" role="alert">
          {(archive.error ?? remove.error)!.message}
        </span>
      )}
    </>
  );
}
