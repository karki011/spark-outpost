import '../site.ts';
import '../styles/changelog.css';

export function setupChangelog() {
  const channel = document.querySelector<HTMLButtonElement>('#channel')!;
  const menu = document.querySelector<HTMLElement>('#channels')!;
  const options = Array.from(menu.querySelectorAll('button'));

  function select(option: HTMLButtonElement) {
    channel.textContent = option.textContent;
    for (const item of options) item.setAttribute('aria-pressed', String(item === option));
    for (const release of document.querySelectorAll<HTMLElement>('.release')) {
      const kind = release.id.includes('-') ? 'beta' : 'stable';
      release.hidden = option.value !== 'all' && option.value !== kind;
    }
  }

  function positionMenu() {
    const rect = channel.getBoundingClientRect();
    const above = rect.bottom + menu.offsetHeight + 8 > innerHeight && rect.top > menu.offsetHeight;
    menu.style.left = rect.left + 'px';
    menu.style.top = (above ? rect.top - menu.offsetHeight - 6 : rect.bottom + 6) + 'px';
  }

  menu.addEventListener('toggle', () => {
    const open = menu.matches(':popover-open');
    channel.setAttribute('aria-expanded', String(open));
    if (open) {
      positionMenu();
      menu.querySelector<HTMLButtonElement>('[aria-pressed=true]')?.focus({ preventScroll: true });
      window.addEventListener('resize', positionMenu);
      window.addEventListener('scroll', positionMenu);
    } else {
      window.removeEventListener('resize', positionMenu);
      window.removeEventListener('scroll', positionMenu);
    }
  });
  for (const option of options) {
    option.addEventListener('click', () => {
      select(option);
      menu.hidePopover();
      channel.focus({ preventScroll: true });
    });
  }
  menu.addEventListener('focusout', (event) => {
    if (
      event.relatedTarget instanceof Node &&
      !menu.contains(event.relatedTarget) &&
      event.relatedTarget !== channel
    ) {
      menu.hidePopover();
    }
  });
  menu.addEventListener('keydown', (event) => {
    const index = options.findIndex((item) => item === document.activeElement);
    const next = { ArrowDown: index + 1, ArrowUp: index - 1, Home: 0, End: options.length - 1 };
    const target = next[event.key as keyof typeof next];
    if (typeof target !== 'number') return;
    event.preventDefault();
    options.at(target % options.length)?.focus();
  });
  function revealRelease() {
    const release = document.getElementById(location.hash.slice(1));
    if (release?.hidden && options[0]) {
      select(options[0]);
      release.scrollIntoView();
    }
  }
  window.addEventListener('hashchange', revealRelease);
  return revealRelease;
}
