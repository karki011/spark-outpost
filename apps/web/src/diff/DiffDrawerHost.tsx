import './diff-frame.css';
import { lazy, Suspense, useCallback, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import type { ChangeEntry } from '@spark-outpost/contracts';
import { Skeleton } from '../ui/loading/Skeleton.tsx';
import type { LineComment } from './drawer/line-selection.ts';

const DiffDrawer = lazy(() =>
  import('./drawer/DiffDrawer.tsx').then((module) => ({ default: module.DiffDrawer })),
);

export interface DiffRequest {
  taskId: string | null;
  target: ChangeEntry | null;
  repo: string | null;
  id: number;
}

export interface DiffDrawerState {
  chatId: string;
  request: DiffRequest | null;
  open(taskId: string | null, target?: ChangeEntry, repo?: string): void;
  close(): void;
  toggle(taskId: string | null, repo?: string): void;
}

export function useDiffDrawer(chatId: string): DiffDrawerState {
  const [request, setRequest] = useState<DiffRequest | null>(null);
  const opener = useRef<HTMLElement | null>(null);
  const asked = useRef(0);
  const open = useCallback((taskId: string | null, target?: ChangeEntry, repo?: string) => {
    const active = document.activeElement;
    if (active instanceof HTMLElement && !active.closest('.dd')) opener.current = active;
    asked.current += 1;
    setRequest({ taskId, target: target ?? null, repo: repo ?? null, id: asked.current });
  }, []);
  const close = useCallback(() => {
    setRequest(null);
    const back = opener.current;
    opener.current = null;
    if (back?.isConnected) requestAnimationFrame(() => back.focus());
  }, []);
  const toggle = useCallback(
    (taskId: string | null, repo?: string) => {
      if (request && !repo) close();
      else open(taskId, undefined, repo);
    },
    [request, open, close],
  );
  return { chatId, request, open, close, toggle };
}

function DrawerShell() {
  return (
    <aside className="dd" aria-label="Changes" aria-busy="true">
      <div className="dd-shell">
        <Skeleton label="Opening the changes" shape="list" rows={8} />
        <Skeleton label="Opening the diff" shape="diff" rows={12} />
      </div>
    </aside>
  );
}

interface DiffDrawerHostProps {
  state: DiffDrawerState;
  taskId: string | null;
  onComment(comment: LineComment): void;
}

export function DiffDrawerHost({ state, taskId, onComment }: DiffDrawerHostProps) {
  const { request, close } = state;
  if (!request) return null;
  return createPortal(
    <Suspense fallback={<DrawerShell />}>
      <DiffDrawer
        chatId={state.chatId}
        taskId={request.taskId ?? taskId}
        target={request.target}
        repo={request.repo}
        requestId={request.id}
        onClose={close}
        onComment={onComment}
      />
    </Suspense>,
    document.body,
  );
}
