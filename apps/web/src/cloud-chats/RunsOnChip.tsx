import { useEffect, useId } from 'react';
import { createPortal } from 'react-dom';
import { useQuery } from '@tanstack/react-query';
import type { CloudTarget } from '@spark-outpost/contracts';
import { useHostedSparks } from '../hosted-sparks/use-hosted-sparks.ts';
import { requestSettings } from '../settings/settings-request.ts';
import { ChevronIcon, CloudIcon, LaptopIcon, PlusIcon, TickIcon } from '../ui/icons.tsx';
import { useMenuPosition } from '../ui/use-menu-position.ts';
import { usePopover } from '../ui/use-popover.ts';
import { LOCAL_CONNECTION } from '../places/place-connection.ts';
import { apiFor } from '../places/place-queries.ts';
import { cloudChatKeys, createCloudChatsApi } from './cloud-chats-api.ts';
import {
  chooseCloudTarget,
  noteCloudSend,
  useCloudSendNote,
  useCloudTarget,
} from './cloud-selection.ts';
import './cloud-chats.css';

const cloudChatsApi = apiFor(LOCAL_CONNECTION, createCloudChatsApi);

const LOST = 'That hosted Spark can’t take this chat now, so it runs on this Mac.';
const MENU_EDGE = 16;
const MENU_ROW = 76;

interface RunsOnChipProps {
  conversationId: string;
  projectId: string | null;
}

function cloudLine(target: CloudTarget | undefined, projectName: string | null): string {
  if (!target) return 'Checking…';
  if (!target.available) return target.reason ?? 'Not available for this chat.';
  const where = projectName
    ? `a fresh clone of ${projectName}`
    : 'its own folder, with no repository';
  return `Works on ${where}. Keeps going when this Mac sleeps.`;
}

export function RunsOnChip({ conversationId, projectId }: RunsOnChipProps) {
  const menuId = useId();
  const { query: saved, sparks } = useHostedSparks();
  const chosen = useCloudTarget(conversationId);
  const note = useCloudSendNote(conversationId);
  const { open, setOpen, toggle, anchorRef, panelRef } = usePopover<
    HTMLButtonElement,
    HTMLDivElement
  >();
  const placed = useMenuPosition({
    open,
    anchorRef,
    panelRef,
    wantedHeight: MENU_ROW * (sparks.length + 2),
    edge: MENU_EDGE,
  });
  const position = { ...placed, width: undefined };
  const targets = useQuery({
    queryKey: cloudChatKeys.targets(projectId),
    queryFn: () => cloudChatsApi.targets(projectId),
    enabled: sparks.length > 0 && (open || chosen !== null),
    staleTime: 30_000,
  });
  const byId = new Map(targets.data?.targets.map((target) => [target.connectionId, target]));
  const chosenTarget = chosen ? byId.get(chosen) : undefined;
  const removed =
    chosen !== null && saved.isSuccess && !sparks.some((spark) => spark.id === chosen);
  const lost =
    removed || (chosen !== null && targets.data !== undefined && !chosenTarget?.available);
  useEffect(() => {
    if (!lost) return;
    chooseCloudTarget(conversationId, null);
    noteCloudSend(conversationId, LOST);
  }, [lost, conversationId]);
  if (sparks.length === 0) {
    return note ? (
      <span className="ctx-runs-on">
        <span className="ctx-unlinked" role="alert">
          {note}
        </span>
      </span>
    ) : null;
  }
  const cloud = chosen !== null && !lost;
  const chosenSpark = sparks.find((spark) => spark.id === chosen);
  const choose = (connectionId: string | null) => {
    setOpen(false);
    anchorRef.current?.focus();
    chooseCloudTarget(conversationId, connectionId);
  };

  return (
    <span className="ctx-runs-on">
      <button
        ref={anchorRef}
        type="button"
        className={cloud ? 'ctx-repo ctx-cloud on' : 'ctx-repo ctx-cloud'}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={menuId}
        onClick={toggle}
      >
        {cloud ? <CloudIcon /> : <LaptopIcon />}
        <span className="ctx-name">
          {cloud ? `Runs on Cloud · ${chosenSpark?.name ?? 'hosted Spark'}` : 'Runs on This Mac'}
        </span>
        <ChevronIcon />
      </button>
      {createPortal(
        <div
          ref={panelRef}
          id={menuId}
          role="menu"
          aria-label="Runs on"
          className={open ? 'mpop runspop open' : 'mpop runspop'}
          style={position}
        >
          <div className="mgroup">Runs on</div>
          <button
            type="button"
            role="menuitemradio"
            className="mopt"
            aria-checked={!cloud}
            onClick={() => choose(null)}
          >
            <span className="mi">
              <LaptopIcon />
            </span>
            <span>
              <b>This Mac</b>
              <small>Works on this computer, in this chat’s folder or worktree.</small>
            </span>
            <TickIcon />
          </button>
          {sparks.map((spark) => {
            const target = byId.get(spark.id);
            const available = target?.available === true;
            return (
              <button
                key={spark.id}
                type="button"
                role="menuitemradio"
                className="mopt"
                aria-checked={cloud && chosen === spark.id}
                aria-disabled={!available}
                onClick={() => {
                  if (available) choose(spark.id);
                }}
              >
                <span className="mi">
                  <CloudIcon />
                </span>
                <span>
                  <b>Cloud · {spark.name}</b>
                  <small>
                    {cloudLine(target, target?.repository ? projectName(target) : null)}
                  </small>
                </span>
                <TickIcon />
              </button>
            );
          })}
          <button
            type="button"
            role="menuitem"
            className="mopt"
            onClick={() => {
              setOpen(false);
              requestSettings('hosted');
            }}
          >
            <span className="mi">
              <PlusIcon />
            </span>
            <span>
              <b>Connect a hosted Spark…</b>
            </span>
          </button>
        </div>,
        document.body,
      )}
      {note && (
        <span className="ctx-unlinked" role="alert">
          {note}
        </span>
      )}
    </span>
  );
}

function projectName(target: CloudTarget): string {
  return target.repository?.split('/').slice(-1)[0] ?? 'this camp';
}
