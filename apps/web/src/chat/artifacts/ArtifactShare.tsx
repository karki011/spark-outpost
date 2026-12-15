import { useState } from 'react';
import {
  artifactSharePath,
  artifactShareSchema,
  type ArtifactPage,
} from '@spark-outpost/contracts';
import { formatBytes } from '../../api/attachments.ts';
import { useRemoteClient } from '../../phone/use-remote-client.ts';
import { ShareButton } from './ShareButton.tsx';

interface ArtifactShareProps {
  page: ArtifactPage;
  version: number;
}

const MARKDOWN_REASON = 'Markdown artifacts can’t be shared yet. Use Copy or Save as… instead.';

export function ArtifactShare({ page, version: shown }: ArtifactShareProps) {
  const { allows } = useRemoteClient();
  const [open, setOpen] = useState(false);
  const [pinned, setPinned] = useState(shown);
  const version = open ? pinned : shown;
  const entry = page.versions.find((item) => item.version === version);
  return (
    <ShareButton
      path={artifactSharePath(page.id, version)}
      queryKey={['artifact-share', page.id, version]}
      shareSchema={artifactShareSchema}
      offered={allows('artifacts') && allows('artifactShare')}
      title={entry?.title ?? page.title}
      lede={`This uploads version ${version} (${formatBytes(entry?.bytes ?? 0)}). Anyone with the link can open it.`}
      heading={(share) => `Shared · version ${share.version}`}
      noun="version"
      plural="artifacts"
      disabledReason={page.kind === 'markdown' ? MARKDOWN_REASON : null}
      onOpenChange={(next) => {
        if (next && !open) setPinned(shown);
        setOpen(next);
      }}
    />
  );
}
