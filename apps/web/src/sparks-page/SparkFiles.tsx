import './spark-files.css';
import { useState } from 'react';
import { SKILLS_FOLDER, SPARK_INSTRUCTIONS_FILE } from '@spark-outpost/contracts';
import { useRemoteClient } from '../phone/use-remote-client.ts';
import { Skeleton } from '../ui/loading/Skeleton.tsx';
import { PlusIcon, WarnIcon } from '../ui/icons.tsx';
import { FileEditor } from './FileEditor.tsx';
import { FileTree } from './FileTree.tsx';
import { useEditedPaths } from './file-drafts.ts';
import { parentFolder } from './folder-model.ts';
import { NewFile, NewSkill } from './NewEntry.tsx';
import { useSparkFolder } from './use-crew-files.ts';

export type FilesScope = 'skills' | 'all';
export type FilesStart = { kind: 'file'; path: string } | { kind: 'new-skill' };

interface SparkFilesProps {
  sparkId: string;
  sparkName: string;
  scope: FilesScope;
  start?: FilesStart | null;
}

type Pane = FilesStart | { kind: 'new-file' };

const FIRST: FilesStart = { kind: 'file', path: SPARK_INSTRUCTIONS_FILE };

export function inSkillsScope(path: string): boolean {
  return path === SPARK_INSTRUCTIONS_FILE || path.startsWith(`${SKILLS_FOLDER}/`);
}

export function SparkFiles({ sparkId, sparkName, scope, start = null }: SparkFilesProps) {
  const folder = useSparkFolder(sparkId);
  const locked = !useRemoteClient().allows('settings');
  const edited = useEditedPaths(sparkId);
  const [pane, setPane] = useState<Pane>(start ?? FIRST);
  const [lastPath, setLastPath] = useState(
    start?.kind === 'file' ? start.path : SPARK_INSTRUCTIONS_FILE,
  );
  const open = (path: string) => {
    setLastPath(path);
    setPane({ kind: 'file', path });
  };

  if (folder.isPending) {
    return (
      <Skeleton
        label="Loading the Spark’s folder"
        shape="list"
        rows={4}
        className="spk-code-wait"
      />
    );
  }
  if (folder.isError) {
    return (
      <div className="spk-files-problem" role="alert">
        <p>
          <WarnIcon /> Couldn’t open this Spark’s folder. {folder.error.message}
        </p>
        <button type="button" className="btn line sm" onClick={() => void folder.refetch()}>
          Try again
        </button>
      </div>
    );
  }

  const { files, problems } = folder.data;
  const shownPath = pane.kind === 'file' ? pane.path : null;
  const shown = shownPath ?? (locked ? lastPath : null);
  const listed =
    scope === 'skills'
      ? files.filter((file) => inSkillsScope(file.path) || file.path === shownPath)
      : files;
  const problemAt = (path: string) => problems.find((entry) => entry.path === path)?.text ?? null;
  return (
    <div className="spk-files">
      <div className="spk-files-side">
        <FileTree
          label={
            scope === 'skills' ? `${sparkName}’s instructions and skills` : `${sparkName}’s folder`
          }
          files={listed}
          selected={pane.kind === 'file' ? pane.path : null}
          edited={edited}
          problems={new Set(problems.map((entry) => entry.path))}
          onSelect={open}
        />
        {!locked && (
          <div className="spk-files-acts">
            <button
              type="button"
              className="btn line sm"
              onClick={() => setPane({ kind: 'new-skill' })}
            >
              <PlusIcon /> New skill
            </button>
            <button
              type="button"
              className="btn line sm"
              onClick={() => setPane({ kind: 'new-file' })}
            >
              <PlusIcon /> New file
            </button>
          </div>
        )}
      </div>
      <div className="spk-files-main">
        <div className="spk-files-new" hidden={locked}>
          {pane.kind === 'new-skill' && (
            <NewSkill
              sparkId={sparkId}
              files={files}
              onCreated={open}
              onCancel={() => open(lastPath)}
            />
          )}
          {pane.kind === 'new-file' && (
            <NewFile
              sparkId={sparkId}
              files={files}
              startFolder={parentFolder(lastPath)}
              onCreated={open}
              onCancel={() => open(lastPath)}
            />
          )}
        </div>
        {shown !== null && (
          <FileEditor
            key={shown}
            sparkId={sparkId}
            path={shown}
            exists={files.some((file) => file.path === shown)}
            files={files}
            folderProblem={problemAt(shown)}
            locked={locked}
            onMoved={open}
            onDeleted={() => open(SPARK_INSTRUCTIONS_FILE)}
          />
        )}
      </div>
    </div>
  );
}
