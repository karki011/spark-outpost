import './camp-rows.css';
import { StatusMark } from '../ui/status-marks.tsx';

export const CAMP_CHATS_MOVED = 'Its chats stay in the list with no camp.';

export function campConversationLabel(exists: boolean): string {
  return exists ? 'Camp conversation' : 'Open camp conversation';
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
