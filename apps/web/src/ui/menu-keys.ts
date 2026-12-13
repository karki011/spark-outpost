const MENU_KEYS = new Set(['ArrowDown', 'ArrowUp', 'Home', 'End']);

export function isMenuKey(key: string): boolean {
  return MENU_KEYS.has(key);
}

export function moveMenuFocus(items: readonly HTMLElement[], key: string): void {
  const index = items.indexOf(document.activeElement as HTMLElement);
  const last = items.length - 1;
  const next =
    key === 'Home' ? 0 : key === 'End' ? last : key === 'ArrowDown' ? index + 1 : index - 1;
  items[next > last ? 0 : next < 0 ? last : next]?.focus();
}
