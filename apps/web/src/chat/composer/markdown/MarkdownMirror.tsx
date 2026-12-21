import { memo, useMemo, type RefObject } from 'react';
import { lineSpans, scanLines, type Block, type Line } from './md-lines.ts';

interface MirrorLineProps {
  text: string;
  block: Block;
  ghost: string | null;
}

const MirrorLine = memo(function MirrorLine({ text, block, ghost }: MirrorLineProps) {
  const spans = useMemo(() => lineSpans(text, block), [text, block]);
  return (
    <div className={`mdl mdl-${block}`}>
      {spans.length === 0 ? (
        <br />
      ) : (
        spans.map((span, index) =>
          span.marks.length === 0 ? (
            span.text
          ) : (
            <span key={index} className={span.marks.map((mark) => `mdm-${mark}`).join(' ')}>
              {span.text}
            </span>
          ),
        )
      )}
      {ghost && <span className="md-ghost">{ghost}</span>}
    </div>
  );
});

const CHUNK_SIZE = 64;

const MirrorChunk = memo(
  function MirrorChunk({ lines, ghost }: { lines: Line[]; ghost: string | null }) {
    return lines.map((line, index) => (
      <MirrorLine
        key={index}
        text={line.text}
        block={line.block}
        ghost={index === lines.length - 1 ? ghost : null}
      />
    ));
  },
  (prev, next) =>
    prev.ghost === next.ghost &&
    prev.lines.length === next.lines.length &&
    prev.lines.every(
      (line, i) => line.text === next.lines[i]?.text && line.block === next.lines[i]?.block,
    ),
);

interface MarkdownMirrorProps {
  text: string;
  mirrorRef: RefObject<HTMLDivElement | null>;
  ghost: string | null;
}

export const MarkdownMirror = memo(function MarkdownMirror({
  text,
  mirrorRef,
  ghost,
}: MarkdownMirrorProps) {
  const chunks = useMemo(() => {
    const lines = scanLines(text);
    const groups: Line[][] = [];
    for (let i = 0; i < lines.length; i += CHUNK_SIZE) groups.push(lines.slice(i, i + CHUNK_SIZE));
    return groups;
  }, [text]);
  return (
    <div ref={mirrorRef} className="mdf-mirror" aria-hidden="true">
      {chunks.map((chunk, index) => (
        <MirrorChunk key={index} lines={chunk} ghost={index === chunks.length - 1 ? ghost : null} />
      ))}
    </div>
  );
});
