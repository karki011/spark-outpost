import { isFindCommand } from '@spark-outpost/contracts';
import { findKeyInit } from '../ui/find-keys.ts';
import { useMenuCommand } from './use-menu-command.ts';

function keyTarget(): Element {
  const focused = document.activeElement;
  return focused && !focused.closest('.xterm') ? focused : document.body;
}

export function useFindMenu(): void {
  useMenuCommand((command) => {
    const init = isFindCommand(command) ? findKeyInit(command) : null;
    if (init) keyTarget().dispatchEvent(new KeyboardEvent('keydown', init));
  });
}
