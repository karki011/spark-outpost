import { requestRemoteTab } from '../phone/devices-tab.ts';
import { ChevronIcon } from '../ui/icons.tsx';
import { sectionAvailable, type SettingsSection } from './section-ids.ts';
import { requestSettings } from './settings-request.ts';
import { requestSettingFocus } from './setting-focus.ts';
import { SHOW_ISLAND_LABEL } from './setting-labels.ts';
import { TERMINAL_RECORD_LABEL } from './TerminalRecordSetting.tsx';
import { islandRows } from './DesktopCompanionSetting.tsx';

function Jump({
  label,
  section,
  focus,
}: {
  label: string;
  section: SettingsSection;
  focus?: string;
}) {
  if (!sectionAvailable(section)) return null;
  return (
    <button
      type="button"
      className="btn ghost settings-jump"
      onClick={() => {
        if (focus) requestSettingFocus(focus);
        requestSettings(section);
      }}
    >
      {label}
      <ChevronIcon />
    </button>
  );
}

export function IslandLink() {
  return islandRows().length ? (
    <Jump label="Spark Island" section="notifications" focus={SHOW_ISLAND_LABEL} />
  ) : null;
}
export function AccessLinks({ onDevices }: { onDevices: () => void }) {
  return (
    <div className="access-links">
      <Jump label="Mac permissions" section="mac" />
      <button
        type="button"
        className="btn ghost settings-jump"
        onClick={() => {
          requestRemoteTab('devices');
          onDevices();
        }}
      >
        Remote access
        <ChevronIcon />
      </button>
      <Jump label="Terminal recording" section="chats" focus={TERMINAL_RECORD_LABEL} />
      <Jump label="Signed-in sites" section="browser" />
    </div>
  );
}
