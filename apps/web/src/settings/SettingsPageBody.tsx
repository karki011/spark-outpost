import { AboutUpdateStatus, useUpdateStatus } from '../desktop/use-update-status.ts';
import { ChevronIcon } from '../ui/icons.tsx';
import { RowHelp } from './RowHelp.tsx';
import { useLayoutEffect, useId, useRef, useState } from 'react';
import type { SetupState } from '@spark-outpost/contracts';
import { phoneSwitchOff, useRemoteClient } from '../phone/use-remote-client.ts';
import { Segmented } from '../ui/Segmented.tsx';
import type { SettingsSection } from './section-ids.ts';
import {
  partsOf,
  type SettingsPartEntry,
  type SettingsSectionEntry,
} from './settings-sections.tsx';

interface SettingsPageBodyProps {
  target: number;
  entry: SettingsSectionEntry;
  part: SettingsSection | null;
  setup: SetupState | undefined;
  onOpenChat: (conversationId: string) => void;
  onSection: (section: SettingsSection) => void;
}

interface PartProps {
  part: SettingsPartEntry;
  setup: SetupState | undefined;
  onOpenChat: (conversationId: string) => void;
}

function PartBody({ part, setup, onOpenChat }: PartProps) {
  const phone = useRemoteClient();
  const off = part.remoteSwitch !== undefined && !phone.allows(part.remoteSwitch);
  return (
    <>
      {off && (
        <p className="set-off-note" role="note">
          {phoneSwitchOff()}
        </p>
      )}
      <div className={off ? 'set-off' : undefined} inert={off}>
        {part.render({ setup, off, onOpenChat })}
      </div>
    </>
  );
}

function StackedPart({
  part,
  setup,
  onOpenChat,
  wanted,
  target,
}: PartProps & { wanted: boolean; target: number }) {
  const titleId = useId();
  const ref = useRef<HTMLElement>(null);
  const [opened, setOpened] = useState(wanted);
  const ready = Boolean(setup);
  useLayoutEffect(() => {
    if (!wanted) return;
    const details = ref.current?.querySelector<HTMLDetailsElement>(':scope > details');
    if (details) details.open = true;
    ref.current?.scrollIntoView({ block: 'start' });
  }, [wanted, target, ready]);
  if (part.disclosure)
    return (
      <section ref={ref} className="set-part">
        <details
          className="settings-group"
          open={opened}
          onToggle={(e) => setOpened(e.currentTarget.open)}
        >
          <summary>
            <ChevronIcon />
            <span id={titleId}>{part.title}</span>
          </summary>
          {opened && (
            <section aria-labelledby={titleId}>
              {part.help && <p className="lede">{part.help}</p>}
              <PartBody part={part} setup={setup} onOpenChat={onOpenChat} />
            </section>
          )}
        </details>
      </section>
    );

  return (
    <section
      ref={ref}
      className="set-part"
      aria-labelledby={part.id === 'assistant' ? undefined : titleId}
    >
      {part.id !== 'assistant' && (
        <div className="settings-heading set-part-title">
          <h4 id={titleId}>{part.title}</h4>{' '}
          {part.help && <RowHelp topic={part.title} text={part.help} />}
        </div>
      )}
      <PartBody part={part} setup={setup} onOpenChat={onOpenChat} />
    </section>
  );
}

function TabbedParts({ entry, part, setup, onOpenChat, onSection }: SettingsPageBodyProps) {
  const parts = partsOf(entry);
  const current = parts.find((candidate) => candidate.id === part) ?? parts[0]!;
  return (
    <>
      <div className="set-part-tabs">
        <Segmented
          ariaLabel={`Show in ${entry.label}`}
          options={parts.map((candidate) => ({ id: candidate.id, label: candidate.title }))}
          value={current.id}
          onChange={(id) => onSection(id as SettingsSection)}
        />
      </div>
      {current.help && <RowHelp topic={current.title} text={current.help} />}
      <PartBody key={current.id} part={current} setup={setup} onOpenChat={onOpenChat} />
    </>
  );
}

function AboutPage(props: SettingsPageBodyProps) {
  const status = useUpdateStatus();
  return (
    <AboutUpdateStatus.Provider value={status}>
      <PageParts {...props} />
    </AboutUpdateStatus.Provider>
  );
}

export function SettingsPageBody(props: SettingsPageBodyProps) {
  return props.entry.id === 'about' ? <AboutPage {...props} /> : <PageParts {...props} />;
}

function PageParts(props: SettingsPageBodyProps) {
  const { entry, part, setup, onOpenChat } = props;
  const parts = partsOf(entry);
  if (!entry.parts) {
    return <PartBody part={parts[0]!} setup={setup} onOpenChat={onOpenChat} />;
  }
  if (entry.tabs) return <TabbedParts {...props} />;
  return (
    <>
      {parts.map((candidate) => (
        <StackedPart
          key={candidate.id}
          part={candidate}
          setup={setup}
          onOpenChat={onOpenChat}
          wanted={candidate.id === part}
          target={props.target}
        />
      ))}
    </>
  );
}
