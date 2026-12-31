import { sparkDesktop } from '../desktop/desktop-bridge.ts';
import { PilotVoiceApproval } from './PilotVoiceApproval.tsx';
import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import {
  pilotTaskApp,
  terminalRequest,
  pastedSecretKinds,
  providerName,
  type RunStatus,
} from '@spark-outpost/contracts';
import { assistantKeys, createAssistantApi } from '../api/assistant.ts';
import { createSetupApi, jevConnected, setupKey } from '../api/setup.ts';
import { usePlaceApi } from '../places/PlaceScope.tsx';
import { useConcealed } from '../app-lock/use-app-lock.ts';
import type { PilotModel } from '../voice/use-pilot.ts';
import { useRunStream } from '../chat/use-run-stream.ts';
import './screen-card.css';

function PilotProgress({ runId, conversationId }: { runId: string; conversationId: string }) {
  const stream = useRunStream(runId, conversationId);
  const active = stream.steps.findLast(
    (step) => !step.done && (step.toolCallId || step.toolName || step.toolKind),
  );
  return (
    <>
      {active && <span>{active.name}</span>}
      {stream.text && <pre>{stream.text}</pre>}
    </>
  );
}

const labels: Record<RunStatus, string> = {
  queued: 'Starting Pilot…',
  running: 'Pilot is working',
  awaiting_approval: 'Pilot needs you',
  succeeded: 'Pilot report',
  cancelled: 'Pilot stopped',
  failed: 'Pilot stopped with an error',
  outcome_unknown: 'Check the app before trying again',
};

export function PilotControls({
  pilot,
  open,
  close,
  compact,
}: {
  pilot: PilotModel;
  open: (id: string, runId?: string, pilotApprovalId?: string) => void;
  close: () => void;
  compact: boolean;
}) {
  const [keepId, setKeepId] = useState<string | null>(null);
  const concealed = useConcealed();
  const setupApi = usePlaceApi(createSetupApi);
  const assistantApi = usePlaceApi(createAssistantApi);
  const setup = useQuery({ queryKey: setupKey, queryFn: setupApi.get });
  const assistant = useQuery({ queryKey: assistantKeys.settings, queryFn: assistantApi.settings });
  const provider = assistant.data?.runsOn?.provider;
  const jevRouting = pilot.jevEnabled && jevConnected(setup.data);
  if (concealed || compact) return null;
  const { content, conversationId, runId, waiting, draft, stopping, search } = pilot;
  if (search) {
    const { browser, query, position, loading, pending, result, failed } = search;
    if (search.suggestedApp) {
      const name = search.suggestedApp === 'browser' ? 'default browser' : 'Slack';
      return (
        <section key={search.id} className="isl-screen" aria-label="Pilot">
          <strong role="status">
            {draft ? 'Open ' + name + '?' : pending ? 'Opening ' + name + '…' : 'Pilot report'}
          </strong>
          {draft && <bdi>{content}</bdi>}
          {result && <span role={result.ok ? 'status' : 'alert'}>{result.message}</span>}
          {failed && <span role="alert">Check your Mac before trying again.</span>}
          <div className="isl-screen-actions">
            {draft && (
              <button type="button" className="isl-btn primary" onClick={search.approve}>
                Open {name}
              </button>
            )}
            <button
              type="button"
              className="isl-btn"
              onClick={() => {
                if (draft || pending) search.dismiss();
                close();
              }}
            >
              {draft || pending ? 'Cancel' : 'Back to Ask'}
            </button>
          </div>
        </section>
      );
    }
    if (search.immediate)
      return (
        <section key={search.id} className="isl-screen" aria-label="Pilot">
          <strong role="status">
            {result || failed ? 'Pilot report' : search.quick ? 'Checking Mac…' : 'Checking tab…'}
          </strong>
          {result && <span role={result.ok ? 'status' : 'alert'}>{result.message}</span>}
          {failed && <span role="alert">Check your Mac before trying again.</span>}
          <div className="isl-screen-actions">
            {result && !result.ok && search.quick && sparkDesktop()?.island.openSettings && (
              <button
                className="isl-btn"
                type="button"
                onClick={() => sparkDesktop()?.island.openSettings?.('mac')}
              >
                Open Mac control
              </button>
            )}
            <button
              type="button"
              className="isl-btn"
              onClick={() => {
                if (pending) search.dismiss();
                close();
              }}
            >
              {pending ? 'Cancel' : 'Back to Ask'}
            </button>
          </div>
        </section>
      );
    const warning = !browser
      ? loading
        ? 'Checking your last search…'
        : 'Search YouTube with Scout first, then ask which video to play.'
      : pastedSecretKinds(content ?? '').length
        ? 'Try again without any secrets.'
        : !setup.data?.profile.macControl
          ? 'Turn on Mac control in Settings → Assistant to use Pilot.'
          : null;
    return (
      <section key={search.id} className="isl-screen" aria-label="Pilot">
        <strong role="status">
          {draft
            ? position
              ? browser
                ? `Play video ${position} in ${browser}?`
                : 'Play a YouTube result'
              : `Search YouTube in ${browser}?`
            : pending
              ? `Opening ${browser}…`
              : 'Pilot report'}
        </strong>
        {draft && warning ? (
          <span>{warning}</span>
        ) : (
          <>
            <span>
              <bdi>{query}</bdi>
            </span>
            {draft && (
              <span>
                {position
                  ? 'Scout will check the selected results page and open the requested video. Only standard video results count.'
                  : 'YouTube receives your search in your browser profile. Then say “Play the second one” to choose a video.'}
              </span>
            )}
            {result && <span role={result.ok ? 'status' : 'alert'}>{result.message}</span>}
            {failed && <span role="alert">Check {browser} before trying again.</span>}
          </>
        )}
        <div className="isl-screen-actions">
          {draft && !warning && (
            <button type="button" className="isl-btn primary" onClick={search.approve}>
              {position ? 'Play video' : 'Search YouTube'}
            </button>
          )}
          <button
            type="button"
            className="isl-btn"
            onClick={() => {
              if (draft || pending) search.dismiss();
              close();
            }}
          >
            {draft ? 'Dismiss' : pending ? 'Cancel' : 'Back to Ask'}
          </button>
        </div>
      </section>
    );
  }
  const app = pilot.wakeEnabled && content && pilotTaskApp(content);
  const routing = pilot.routing;
  const keep = !!app && !!pilot.requestId && keepId === pilot.requestId;
  const reason =
    content === 'Unsupported Terminal export' ||
    (content && terminalRequest(content) && setup.data?.profile.macControl)
      ? 'Use push-to-talk or address Scout with Voice ID. Try “export demo color equals blue”. Only simple, non-secret variables are supported.'
      : !content
        ? 'Say “Pilot mode” followed by the task.'
        : content.length > 4000
          ? 'Try a shorter task.'
          : pastedSecretKinds(content).length
            ? 'Try again without any secrets.'
            : !setup.data?.profile.macControl
              ? 'Turn on Mac control in Settings → Assistant to use Pilot.'
              : !provider
                ? 'Choose a provider in Settings → Assistant → Advanced assistant settings.'
                : null;
  return (
    <section className="isl-screen" aria-label="Pilot">
      <strong role="status">
        {draft
          ? keep
            ? 'Pilot · Follow-ups'
            : 'Pilot · One task'
          : stopping
            ? 'Stopping Pilot…'
            : waiting
              ? 'Pilot needs you'
              : pilot.ready
                ? 'Pilot ready'
                : labels[pilot.status ?? 'queued']}
      </strong>
      {routing && (
        <span title={`Routing took ${routing.elapsedMs} ms`}>
          {routing.decision === 'jev'
            ? 'Jev → '
            : routing.decision === 'fallback'
              ? 'Jev fallback → '
              : ''}
          {routing.provider ? providerName(routing.provider) : 'Mac control'}
        </span>
      )}
      {content && !pastedSecretKinds(content).length && (
        <span>
          {pilot.replacing && 'Next request · '}
          {content}
        </span>
      )}
      {draft && (
        <span>
          {reason ?? (
            <>
              {jevRouting &&
                !keep &&
                'TypeSafe’s Jev may receive redacted request text for routing. '}
              {providerName(provider!)} may receive your request, app names and approved app or page
              content. Starting a single app opens it without another prompt. Review app reads,
              browser actions and drafts on this Mac.
            </>
          )}
        </span>
      )}
      {draft && setup.data?.profile.macControl === false && sparkDesktop()?.island.openSettings && (
        <button
          className="isl-btn"
          type="button"
          onClick={() => sparkDesktop()?.island.openSettings?.('mac')}
        >
          Open Mac control
        </button>
      )}
      {draft && !reason && app && (
        <label className="isl-pilot-ready">
          <input
            type="checkbox"
            checked={keep}
            onChange={(e) => setKeepId(e.target.checked ? (pilot.requestId ?? null) : null)}
          />
          <span>
            Keep Pilot ready for 90 seconds from Start
            <br />
            <small>
              Say “Hey Spark” to ask about {app} again. Each read still asks for approval.
            </small>
          </span>
        </label>
      )}
      {pilot.ready && (
        <span role="status">Ready for another question about {pilot.sessionApp}</span>
      )}
      {pilot.active &&
        conversationId &&
        runId &&
        !pilot.replacing &&
        !stopping &&
        !pilot.answer && (
          <PilotProgress key={runId} runId={runId} conversationId={conversationId} />
        )}
      {pilot.answer && <pre>{pilot.answer}</pre>}
      {pilot.voiceCard && conversationId && (
        <PilotVoiceApproval
          key={JSON.stringify(pilot.voiceCard)}
          card={pilot.voiceCard}
          conversationId={conversationId}
        />
      )}
      {pilot.error && <span role="alert">{pilot.error}</span>}
      <div className="isl-screen-actions">
        {draft && !reason && (
          <button
            type="button"
            className="isl-btn primary"
            onClick={() => pilot.start(jevRouting, keep)}
          >
            Start Pilot
          </button>
        )}
        {conversationId && runId && !pilot.replacing && (
          <button
            type="button"
            className="isl-btn primary"
            onClick={() => open(conversationId, runId, pilot.approvalId)}
          >
            {waiting ? 'Review in Spark' : 'Open in Spark'}
          </button>
        )}
        {pilot.active ? (
          <button type="button" className="isl-btn" onClick={pilot.stop} disabled={stopping}>
            Stop Pilot
          </button>
        ) : (
          <button type="button" className="isl-btn" onClick={close}>
            {draft ? 'Dismiss' : pilot.ready ? 'End Pilot' : 'Back to Ask'}
          </button>
        )}
      </div>
    </section>
  );
}
