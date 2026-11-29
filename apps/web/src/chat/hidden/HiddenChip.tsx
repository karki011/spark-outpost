import './hidden-chip.css';
import { memo } from 'react';
import { LockIcon } from '../../ui/icons.tsx';
import { useTooltip } from '../../ui/Tooltip.tsx';
import { hiddenReason, markerParts } from './hidden-marker.ts';

const WORD = 'Hidden';

interface HiddenChipProps {
  kind: string;
  inert?: boolean | undefined;
}

function ChipBody({ kind }: { kind: string }) {
  return (
    <>
      <LockIcon />
      <span className="hidden-chip-word" aria-hidden="true">
        {WORD}
      </span>
      <span className="hidden-chip-raw" aria-hidden="true">{`[redacted:${kind}]`}</span>
    </>
  );
}

function FocusableChip({ kind }: { kind: string }) {
  const reason = hiddenReason(kind);
  const { triggerProps, tooltip, show } = useTooltip(reason, { side: 'top' });
  return (
    <>
      <span
        className="hidden-chip"
        role="note"
        tabIndex={0}
        data-hidden={kind}
        aria-label={`${WORD}. ${reason}`}
        {...triggerProps}
        aria-describedby={undefined}
        onClick={(event) => show(event.currentTarget)}
      >
        <ChipBody kind={kind} />
      </span>
      {tooltip}
    </>
  );
}

export const HiddenChip = memo(function HiddenChip({ kind, inert = false }: HiddenChipProps) {
  if (!inert) return <FocusableChip kind={kind} />;
  const reason = hiddenReason(kind);
  return (
    <span
      className="hidden-chip"
      role="note"
      data-hidden={kind}
      aria-label={`${WORD}. ${reason}`}
      title={reason}
    >
      <ChipBody kind={kind} />
    </span>
  );
});

interface HiddenTextProps {
  text: string;
  inert?: boolean | undefined;
}

export function HiddenText({ text, inert }: HiddenTextProps) {
  const parts = markerParts(text);
  if (parts.length === 1 && parts[0]!.kind === null) return text;
  return parts.map((part, index) =>
    part.kind === null ? part.text : <HiddenChip key={index} kind={part.kind} inert={inert} />,
  );
}
