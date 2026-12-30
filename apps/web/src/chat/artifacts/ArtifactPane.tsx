import './artifacts.css';
import { useEffect, useRef, type ReactNode } from 'react';
import { useQuery } from '@tanstack/react-query';
import {
  ARTIFACT_FILE_EXTENSIONS,
  ARTIFACT_FRAME_SANDBOX,
  artifactPath,
  artifactViewSchema,
  REMOTE_SWITCH_LABELS,
  type ArtifactPage,
  type ArtifactView,
} from '@spark-outpost/contracts';
import { usePaneRemote } from '../../phone/use-pane-remote.ts';
import { phoneSwitchOff } from '../../phone/use-remote-client.ts';
import { usePlaceConnection } from '../../places/PlaceScope.tsx';
import { copyButtonText, useCopyFeedback } from '../../ui/use-copy-feedback.ts';
import { ChoicePicker } from '../../ui/ChoicePicker.tsx';
import { ExportButton } from '../../ui/ExportButton.tsx';
import { CopyIcon } from '../../ui/icons.tsx';
import { Markdown } from '../markdown/Markdown.tsx';
import type { ArtifactPaneChoice } from './artifact-pane-store.ts';
import { ArtifactShare } from './ArtifactShare.tsx';

interface ArtifactPaneProps {
  page: ArtifactPage;
  choice: ArtifactPaneChoice;
  lead: ReactNode;
  trail: ReactNode;
}

function SvgImage({ view }: { view: ArtifactView }) {
  const src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(view.text)}`;
  return <img className="art-svg" src={src} alt={view.title} />;
}

function HtmlFrame({ view }: { view: ArtifactView }) {
  const { remote } = usePaneRemote();
  const src = remote ? `/api${artifactPath(view.id, view.version, 'page')}` : view.viewUrl;
  if (!src) return <p className="art-note">This page can't be shown right now.</p>;
  return (
    <iframe
      key={src}
      className="art-frame"
      title={view.title}
      src={src}
      sandbox={ARTIFACT_FRAME_SANDBOX}
      referrerPolicy="no-referrer"
    />
  );
}

function ArtifactBody({ view }: { view: ArtifactView }) {
  if (view.kind === 'html') return <HtmlFrame view={view} />;
  if (view.kind === 'svg') return <SvgImage view={view} />;
  return (
    <div className="art-doc">
      <Markdown text={view.text} />
    </div>
  );
}

export function ArtifactPane({ page, choice, lead, trail }: ArtifactPaneProps) {
  const latest = page.versions.at(-1)?.version ?? 1;
  const version = choice.current.version ?? latest;
  const copied = useCopyFeedback();
  const { remote, allows } = usePaneRemote();
  const switchedOff = remote && !allows('artifacts');
  const { request } = usePlaceConnection();
  const titleRef = useRef<HTMLElement>(null);
  useEffect(() => {
    if (choice.takeFocus()) titleRef.current?.focus({ preventScroll: true });
  }, [choice]);
  const view = useQuery({
    queryKey: ['artifact', page.id, version],
    queryFn: () => request(artifactViewSchema, artifactPath(page.id, version, 'view')),
    staleTime: Infinity,
    enabled: !switchedOff,
  });
  return (
    <section className="art" aria-label={`Artifact ${page.title}`}>
      <div className="art-head">
        {lead}
        <b ref={titleRef} className="art-title" tabIndex={-1}>
          {view.data?.title ?? page.title}
        </b>
        <div className="art-version">
          <ChoicePicker
            label="Version"
            choices={page.versions.map((entry) => ({
              id: String(entry.version),
              label: `v${entry.version}`,
            }))}
            value={String(version)}
            onChange={(id) => choice.pickVersion(Number(id))}
          />
        </div>
        <button
          type="button"
          className="btn ghost sm"
          disabled={!view.data}
          onClick={() => view.data && copied.copy(view.data.text)}
        >
          <CopyIcon />
          {copyButtonText(copied.state)}
        </button>
        {!remote && (
          <ExportButton
            url={`/api${artifactPath(page.id, version, 'file')}`}
            fileName={`${page.title}.${ARTIFACT_FILE_EXTENSIONS[page.kind]}`}
            label="Save as…"
          />
        )}
        <ArtifactShare page={page} version={version} />
        {trail}
      </div>
      {page.kind === 'html' && (
        <p className="art-badge">The page can’t reach the internet or Spark.</p>
      )}
      <div className="art-body">
        {switchedOff ? (
          <p className="art-note">
            {phoneSwitchOff()}: {REMOTE_SWITCH_LABELS.artifacts}. Turn it on in Remote control
            there.
          </p>
        ) : view.data ? (
          <ArtifactBody view={view.data} />
        ) : (
          <p className="art-note" role="status">
            {view.isError ? 'This artifact could not be opened.' : 'Opening the artifact…'}
          </p>
        )}
      </div>
    </section>
  );
}
