import type { UserPlugin } from '@spark-outpost/contracts';
import { requestSettingFocus } from '../../settings/setting-focus.ts';
import { requestSettings } from '../../settings/settings-request.ts';
import { isChecking, isOn, needsConfirm, pluginAdds } from '../../settings/plugin-model.ts';
import { PLUGINS_LABEL } from '../../settings/PluginsSettings.tsx';
import { usePluginSwitch, useUserPlugins } from '../../settings/use-user-plugins.ts';
import { QueryWait } from '../../ui/loading/QueryWait.tsx';
import { Skeleton } from '../../ui/loading/Skeleton.tsx';
import { SetupSwitch } from '../project/SetupCard.tsx';
import { ToolRow, type ToolFlag } from './ToolRow.tsx';
import { ToolsGroupFrame, useToolsId } from './ToolsGroupFrame.tsx';

function reviewInSettings(): void {
  requestSettings('chats');
  requestSettingFocus(PLUGINS_LABEL);
}

interface PluginStatus extends ToolFlag {
  detail: string;
}

function pluginStatus(plugin: UserPlugin, error: string | null): PluginStatus | null {
  if (error) return { tone: 'bad', word: 'Failed', detail: error };
  if (!plugin.loadable)
    return {
      tone: 'bad',
      word: 'Can’t load',
      detail: plugin.unloadableReason ?? 'Can’t load in chats',
    };
  if (plugin.changed)
    return { tone: 'warn', word: 'Changed', detail: 'Changed · check it in Settings' };
  if (isChecking(plugin))
    return { tone: 'quiet', word: 'Checking', detail: 'Spark is checking it' };
  return null;
}

function PluginRow({ plugin }: { plugin: UserPlugin }) {
  const toggle = usePluginSwitch(plugin);
  const checked = isOn(plugin);
  const status = pluginStatus(plugin, toggle.error);
  const noteId = useToolsId(`plugin-note-${plugin.key}`);
  return (
    <ToolRow
      name={plugin.name}
      note={status?.detail ?? pluginAdds(plugin)}
      noteId={noteId}
      flag={status}
    >
      <SetupSwitch
        label={`Use ${plugin.name} in all Claude chats`}
        checked={checked}
        describedBy={noteId}
        disabled={toggle.busy || !plugin.loadable || (!checked && isChecking(plugin))}
        onChange={(on) => {
          if (on && needsConfirm(plugin)) reviewInSettings();
          else toggle.set(on);
        }}
      />
    </ToolRow>
  );
}

export function PluginTools() {
  const plugins = useUserPlugins();
  const list = plugins.data?.plugins ?? [];
  if (plugins.data && list.length === 0) return null;
  return (
    <ToolsGroupFrame
      groupKey="plugins"
      kind="plugins"
      title="Claude plugins"
      scope="all Claude chats"
      summary={plugins.data ? `${list.filter(isOn).length} on` : null}
    >
      <QueryWait query={plugins} what="your plugins">
        <Skeleton label="Loading your plugins" shape="list" rows={2} />
      </QueryWait>
      {list.length > 0 && (
        <ul aria-label={PLUGINS_LABEL}>
          {list.map((plugin) => (
            <PluginRow key={plugin.key} plugin={plugin} />
          ))}
        </ul>
      )}
    </ToolsGroupFrame>
  );
}
