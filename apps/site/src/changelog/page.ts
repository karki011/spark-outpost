import '../site.ts';

import '../styles/changelog.css';

const channel = document.querySelector<HTMLSelectElement>('#channel');
if (channel) {
  function filter(value: string) {
    for (const release of document.querySelectorAll<HTMLElement>('.release')) {
      const kind = release.id.includes('-') ? 'beta' : 'stable';
      release.hidden = value !== 'all' && value !== kind;
    }
  }
  channel.addEventListener('change', () => filter(channel.value));
  window.addEventListener('hashchange', () => {
    const release = document.getElementById(location.hash.slice(1));
    if (release?.hidden) {
      channel.value = 'all';
      filter('all');
      release.scrollIntoView();
    }
  });
}
