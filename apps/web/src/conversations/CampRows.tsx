import './camp-rows.css';
import { PinIcon } from '../ui/icons.tsx';
import { StatusMark } from '../ui/status-marks.tsx';

export const CAMP_CHATS_MOVED = 'Its chats stay in the list with no camp.';

export function campConversationLabel(exists: boolean): string {
  return exists ? 'Camp conversation' : 'Open camp conversation';
}

export function OpenCampRow({ exists, onOpen }: { exists: boolean; onOpen: () => void }) {
  return (
    <button type="button" className="camp-open" onClick={onOpen}>
      <PinIcon />
      <span>{campConversationLabel(exists)}</span>
    </button>
  );
}

interface CampDoneFoldProps {
  count: number;
  shown: boolean;
  onToggle: () => void;
}

export function CampDoneFold({ count, shown, onToggle }: CampDoneFoldProps) {
  return (
    <button type="button" className="camp-done" aria-expanded={shown} onClick={onToggle}>
      <StatusMark kind="done" />
      <span className="camp-done-count">{count} done</span>
      <span className="camp-done-toggle">{shown ? 'Hide' : 'Show'}</span>
    </button>
  );
}
