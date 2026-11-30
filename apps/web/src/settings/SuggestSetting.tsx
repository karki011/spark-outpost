import { ProfileSwitchSetting } from './ProfileSwitchSetting.tsx';

export const SUGGEST_LABEL = 'Suggest as I type';

export function SuggestSetting({ enabled }: { enabled: boolean }) {
  return (
    <ProfileSwitchSetting
      enabled={enabled}
      label={SUGGEST_LABEL}
      info="Shows dimmed text after the caret from your project's file paths and lines you typed in its chats. Tab takes it. Nothing leaves the Mac."
      doc={{ page: 'suggestions-as-you-type' }}
      hint={(on) =>
        on
          ? 'The message box suggests the rest of a path or a line you typed before.'
          : 'The message box shows no suggestions.'
      }
      toUpdate={(value) => ({ suggestAsYouType: value })}
    />
  );
}
