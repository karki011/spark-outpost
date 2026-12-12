import '@fontsource-variable/inter/wght.css';
import '@fontsource-variable/geist-mono/wght.css';
import './styles/base.css';

const nav = document.querySelector('.site-nav');
const toggle = nav?.querySelector('button');
if (nav && toggle) {
  toggle.hidden = false;
  const close = () => toggle.setAttribute('aria-expanded', 'false');
  toggle.addEventListener('click', () =>
    toggle.setAttribute('aria-expanded', String(toggle.getAttribute('aria-expanded') !== 'true')),
  );
  nav.addEventListener('keydown', (event) => {
    if (
      event instanceof KeyboardEvent &&
      event.key === 'Escape' &&
      toggle.getAttribute('aria-expanded') === 'true'
    ) {
      close();
      toggle.focus();
    }
  });
  document.addEventListener('click', (event) => {
    if (event.target !== toggle) close();
  });
  nav.addEventListener('focusout', (event) => {
    if (
      event instanceof FocusEvent &&
      event.relatedTarget instanceof Node &&
      !nav.contains(event.relatedTarget)
    )
      close();
  });
}
export function updateNav() {
  const page = location.pathname.startsWith('/docs/')
    ? '/docs/'
    : location.pathname.replace(/\.html$/, '');
  for (const link of document.querySelectorAll<HTMLAnchorElement>('#pages a')) {
    if (!link.hash && link.pathname.replace(/\.html$/, '') === page)
      link.setAttribute('aria-current', 'page');
    else link.removeAttribute('aria-current');
  }
}
