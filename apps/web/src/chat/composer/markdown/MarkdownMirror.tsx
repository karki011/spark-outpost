import { memo, useMemo, type RefObject } from 'react';
import { lineSpans, scanLines, type Block } from './md-lines.ts';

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
  const lines = useMemo(() => scanLines(text), [text]);
  return (
    <div ref={mirrorRef} className="mdf-mirror" aria-hidden="true">
      {lines.map((line, index) => (
        <MirrorLine
          key={index}
          text={line.text}
          block={line.block}
          ghost={index === lines.length - 1 ? ghost : null}
        />
      ))}
    </div>
  );
});
