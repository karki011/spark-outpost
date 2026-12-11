import './not-reviewed-tag.css';
import { ShieldIcon } from '../ui/icons.tsx';
import { useTooltip } from '../ui/Tooltip.tsx';

const NOT_REVIEWED_LABEL = 'Not reviewed by Spark';
const NOT_REVIEWED_DETAIL =
  "Spark can't see this agent's own permission checks. Every step is recorded; steps it didn't ask about are marked ran without review.";

export function NotReviewedTag() {
  const { triggerProps, tooltip } = useTooltip(NOT_REVIEWED_DETAIL, { side: 'top' });
  return (
    <>
      <span
        className="unreviewed-tag"
        role="note"
        tabIndex={0}
        aria-label={`${NOT_REVIEWED_LABEL}. ${NOT_REVIEWED_DETAIL}`}
        {...triggerProps}
      >
        <ShieldIcon />
        <span>{NOT_REVIEWED_LABEL}</span>
      </span>
      {tooltip}
    </>
  );
}
