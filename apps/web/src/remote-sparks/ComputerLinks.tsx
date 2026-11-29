import './computer-links.css';
import { remoteSparkOrigin, type RemoteSparkLinks } from '@spark-outpost/contracts';
import { MenuItem } from '../conversations/MenuShell.tsx';
import { CheckIcon } from '../ui/icons.tsx';
import { SWITCHER_MENU, THIS_COMPUTER_MARK, waitingTotal } from './remote-sparks-copy.ts';
import { SparkIcon } from './SparkIcon.tsx';
import { SparkStatus } from './SparkStatus.tsx';
import { SwitcherButton } from './SwitcherButton.tsx';
import { useComputerLinks } from './use-computer-links.ts';

const ICON_SIZE = 20;

function LinkRows({ sparks, inMenu }: { sparks: RemoteSparkLinks['sparks']; inMenu: boolean }) {
  return sparks.map((spark) => (
    <a
      key={spark.id}
      className="rs-link"
      role={inMenu ? 'menuitem' : undefined}
      href={`${remoteSparkOrigin(spark.hostname)}/`}
    >
      <SparkIcon icon={null} size={ICON_SIZE} name={spark.name} />
      <span className="rs-link-name">{spark.name}</span>
      {spark.status && <SparkStatus spark={{ status: spark.status, needsYou: spark.needsYou }} />}
    </a>
  ));
}

export function ComputerLinksMenu() {
  const links = useComputerLinks();
  if (!links) return null;
  const { name } = links.local;
  return (
    <SwitcherButton name={name} customName={name} icon={null} total={waitingTotal(links.sparks)}>
      {(closeMenu) => (
        <>
          <MenuItem
            icon={<SparkIcon icon={null} size={ICON_SIZE} name={name} />}
            label={name}
            checked
            onSelect={closeMenu}
          />
          <LinkRows sparks={links.sparks} inMenu />
        </>
      )}
    </SwitcherButton>
  );
}

export function ComputerLinksGroup() {
  const links = useComputerLinks();
  if (!links) return null;
  const { name } = links.local;
  return (
    <div className="rs-links" role="group" aria-label={SWITCHER_MENU}>
      <p className="rs-links-title" aria-hidden="true">
        {SWITCHER_MENU}
      </p>
      <p className="rs-link rs-link-here">
        <SparkIcon icon={null} size={ICON_SIZE} name={name} />
        <span className="rs-link-name">{name}</span>
        <span className="rs-status">
          <CheckIcon />
          {THIS_COMPUTER_MARK}
        </span>
      </p>
      <LinkRows sparks={links.sparks} inMenu={false} />
    </div>
  );
}
