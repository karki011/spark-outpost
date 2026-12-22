import { useRailTooltip } from './navigation/use-rail-tooltip.ts';
import './sidebar-recording.css';
import { openTodayMeeting } from '../calendar/today-request.ts';
import { useRecordingDetail } from '../meetings/index.ts';
import { LiveElapsed } from '../ui/LiveElapsed.tsx';

export function SidebarRecording({ id }: { id: string }) {
  const recording = useRecordingDetail(id);
  const label = `Recording ${recording.title}. Open transcript`;
  const { triggerProps, tooltip } = useRailTooltip(label);
  return (
    <>
      <button
        type="button"
        className="sidebar-rec"
        aria-label={label}
        {...triggerProps}
        onClick={() => openTodayMeeting(id)}
      >
        <span className="sidebar-rec-dot" aria-hidden="true" />
        <span className="sidebar-rec-word">Rec</span>
        {recording.startedAt !== null && (
          <LiveElapsed since={recording.startedAt} className="sidebar-rec-time" />
        )}
      </button>
      {tooltip}
    </>
  );
}
