import { updateNav } from './site.ts';
import { setupFeatures } from './features.ts';
import { setupDocs } from './docs/page.ts';
import { setupChangelog } from './changelog/page.ts';
import { setUpDownloads } from './download/download.ts';
import { setupNavigation } from './navigation.ts';
import { setupHome } from './home/home.ts';
import { setupSecurity } from './security.ts';

function mount(main: HTMLElement) {
  void setUpDownloads();
  if (main.matches('.docs')) setupDocs();
  else if (main.matches('.changelog')) return setupChangelog();
  else if (main.querySelector('[data-story]')) setupFeatures();
  else if (main.matches('.security')) setupSecurity(main);
  else setupHome(main);
  return undefined;
}

if (
  location.pathname === '/' &&
  /^#(agents|delegation|threads|ship|follow-up|browser|mac|calendar|connectors|phone|privacy|more)$/.test(
    location.hash,
  )
) {
  location.replace('/features.html' + location.hash);
} else {
  setupNavigation(mount, updateNav);
}
