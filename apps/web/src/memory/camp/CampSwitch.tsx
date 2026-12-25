import { useRef, useState } from 'react';
import { anchorFor } from '../../conversations/menu-anchor.ts';
import { MenuItem, MenuShell, type MenuAnchor } from '../../conversations/MenuShell.tsx';
import { CampIcon, ChevronIcon } from '../../ui/icons.tsx';
import { showCampBriefing } from '../memory-route.ts';
import { useCampList } from './use-camp-briefing.ts';

export function CampSwitch({ campId, name }: { campId: string; name: string }) {
  const button = useRef<HTMLButtonElement>(null);
  const [anchor, setAnchor] = useState<MenuAnchor | null>(null);
  const camps = [...(useCampList().data?.camps ?? [])].sort((one, other) =>
    one.name.localeCompare(other.name),
  );
  return (
    <>
      <button
        ref={button}
        type="button"
        className="btn ghost sm cb-switch"
        aria-label={`${name}, open another camp`}
        aria-haspopup="menu"
        aria-expanded={anchor !== null}
        onClick={(event) => setAnchor(anchor ? null : anchorFor(event.currentTarget, null))}
      >
        <span>{name}</span>
        <ChevronIcon />
      </button>
      {anchor && (
        <MenuShell
          anchor={anchor}
          label="Open another camp"
          page="camps"
          trigger={button}
          onClose={() => setAnchor(null)}
        >
          {camps.map((camp) => (
            <MenuItem
              key={camp.id}
              icon={<CampIcon />}
              label={camp.name}
              checked={camp.id === campId}
              onSelect={() => {
                setAnchor(null);
                button.current?.focus();
                showCampBriefing(camp.id);
              }}
            />
          ))}
        </MenuShell>
      )}
    </>
  );
}
