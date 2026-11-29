import { useEffect, useState } from 'react';
import { copyButtonText, useCopyFeedback } from '../../ui/use-copy-feedback.ts';
import { HiddenChip, HiddenText } from '../hidden/HiddenChip.tsx';
import { hasMarker, markerPieces } from '../hidden/hidden-marker.ts';
import { highlight, highlightLines, resolveLanguage, type CodeToken } from './highlighter.ts';

interface CodeBlockProps {
  code: string;
  language: string | undefined;
  streaming: boolean;
}

type Painted = { code: string; html: string } | { code: string; lines: CodeToken[][] };

function TokenLine({ tokens }: { tokens: readonly CodeToken[] }) {
  const pieces = markerPieces(tokens.map(({ content, color }) => ({ text: content, color })));
  return (
    <span className="line">
      {pieces.map((piece, index) =>
        piece.kind === null ? (
          <span
            key={index}
            style={piece.segment.color ? { color: piece.segment.color } : undefined}
          >
            {piece.text}
          </span>
        ) : (
          <HiddenChip key={index} kind={piece.kind} />
        ),
      )}
    </span>
  );
}

function TokenLines({ lines }: { lines: readonly CodeToken[][] }) {
  return (
    <pre style={{ color: 'var(--code-foreground)' }}>
      <code>
        {lines.map((tokens, index) => (
          <span key={index}>
            {index > 0 && '\n'}
            <TokenLine tokens={tokens} />
          </span>
        ))}
      </code>
    </pre>
  );
}

function PaintedCode({ code, painted }: { code: string; painted: Painted | null }) {
  if (painted?.code !== code) {
    return (
      <div className="md-pre">
        <pre>
          <code>
            <HiddenText text={code} />
          </code>
        </pre>
      </div>
    );
  }
  if ('html' in painted) {
    return <div className="md-pre" dangerouslySetInnerHTML={{ __html: painted.html }} />;
  }
  return (
    <div className="md-pre">
      <TokenLines lines={painted.lines} />
    </div>
  );
}

export function CodeBlock({ code, language, streaming }: CodeBlockProps) {
  const resolved = resolveLanguage(language);
  const [painted, setPainted] = useState<Painted | null>(null);

  useEffect(() => {
    if (!resolved || streaming) return;
    let current = true;
    const paint: Promise<Painted> = hasMarker(code)
      ? highlightLines(code, resolved).then((lines) => ({ code, lines }))
      : highlight(code, resolved).then((html) => ({ code, html }));
    paint
      .then((result) => {
        if (current) setPainted(result);
      })
      .catch(() => undefined);
    return () => {
      current = false;
    };
  }, [code, resolved, streaming]);

  const { state: copyState, copy } = useCopyFeedback();

  return (
    <figure className="md-code">
      <figcaption>
        <span>{language || 'text'}</span>
        <button type="button" className="md-copy" onClick={() => copy(code)}>
          {copyButtonText(copyState)}
        </button>
      </figcaption>
      <PaintedCode code={code} painted={painted} />
    </figure>
  );
}
