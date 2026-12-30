import { useEffect, useRef, useState } from 'react';
import {
  VOICE_APPROVAL_NOTE,
  PILOT_READY_MS,
  pilotReadApp,
  pilotCandidate,
  pilotTaskApp,
  pilotBundleId,
  type ConversationDetail,
  type PilotRequest,
} from '@spark-outpost/contracts';

import { createAssistantApi } from '../api/assistant.ts';
import { LOCAL_CONNECTION } from '../places/place-connection.ts';
import { apiFor } from '../places/place-queries.ts';

const thisComputer = apiFor(LOCAL_CONNECTION, createAssistantApi);

function revoke(id: string, delay = 500) {
  void thisComputer.endPilot(id).catch(() => {
    if (delay <= 16000) setTimeout(() => revoke(id, delay * 2), delay);
    else console.warn('Could not confirm End Pilot. The original deadline still applies.');
  });
}

interface Session {
  confirmed: boolean;
  sessionId: string;
  app: string;
  until: number;
  requestId: string;
  launch: boolean;
}

function readyRun(session: Session, detail: ConversationDetail | undefined) {
  if (!detail) return;
  const latest = detail.runs.findLast((r) => !r.parentRunId && !r.workflowLane && !r.prFollowUp);
  if (
    !latest?.pilot ||
    latest.userMessageId !== session.requestId ||
    latest.status !== 'succeeded' ||
    latest.cancelRequested
  )
    return;
  const approvals = detail.approvals.filter((a) => a.runId === latest.id);
  if (!approvals.length && session.launch && session.requestId === session.sessionId)
    return latest.id;
  if (
    !approvals.length ||
    !approvals.every(
      (a) =>
        a.status === 'allowed' &&
        a.decidedBy === 'user' &&
        a.note !== VOICE_APPROVAL_NOTE &&
        !a.answeredDevice,
    )
  )
    return;
  const bundle = pilotBundleId(session.app)?.toLowerCase();
  if (
    bundle &&
    approvals.some((a) => {
      const action = a.payload.sparkAction;
      return action?.action === 'mac_use_app' && action.bundleId.toLowerCase() === bundle;
    })
  )
    return latest.id;
}

export function usePilotSession(detail: ConversationDetail | undefined, enabled: boolean) {
  const current = useRef<Session | null>(null);
  const [session, setSession] = useState<Session | null>(null);
  function save(value: Session | null) {
    current.current = value;
    setSession(value);
  }
  function end() {
    const prior = current.current;
    if (!prior) return;
    save(null);
    revoke(prior.sessionId);
  }
  useEffect(() => {
    if (!session) return;
    const timer = setTimeout(
      () => {
        if (current.current === session) {
          current.current = null;
          setSession(null);
          revoke(session.sessionId);
        }
      },
      enabled ? Math.max(0, session.until - Date.now()) : 0,
    );
    return () => clearTimeout(timer);
  }, [session, enabled]);
  const approved = enabled && session?.confirmed && readyRun(session, detail);
  return {
    end,
    app: session?.app,
    ready: !!approved,
    submitted(input: PilotRequest, readyUntil: number | undefined) {
      if (!input.followUp) return;
      const prior = current.current;
      if (prior?.requestId !== input.id) {
        if (input.followUp === 'ready' && readyUntil) revoke(input.id);
        return;
      }
      if (!readyUntil || readyUntil <= Date.now()) return end();
      save({ ...prior, confirmed: true, until: Math.min(prior.until, readyUntil) });
    },
    begin(input: PilotRequest) {
      end();
      const app = pilotTaskApp(input.content);
      save(
        app
          ? {
              confirmed: false,
              sessionId: input.id,
              launch: pilotCandidate(input.content)?.intent === 'open_app',
              app,
              until: Date.now() + PILOT_READY_MS,
              requestId: input.id,
            }
          : null,
      );
    },
    take(input: PilotRequest) {
      const prior = current.current;
      const now = Date.now();
      const runId =
        enabled &&
        prior?.confirmed &&
        now < prior.until &&
        now >= prior.until - PILOT_READY_MS &&
        readyRun(prior, detail);
      if (!prior || !runId || pilotReadApp(input.content) !== prior.app) {
        end();
        return;
      }
      save({ ...prior, confirmed: false, requestId: input.id });
      return runId;
    },
  };
}
