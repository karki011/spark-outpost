import '@fontsource-variable/inter/wght.css';
import '@fontsource-variable/geist-mono/wght.css';
import './styles/home.css';
import './styles/checkout.css';
import './styles/field.css';
import { setUpDownloads } from './download/download.ts';
import { setupCheckout } from './features/checkout.ts';
import { setupField } from './features/field.ts';

if (
  /^#(agents|delegation|threads|ship|follow-up|browser|mac|calendar|connectors|phone|privacy|more)$/.test(
    location.hash,
  )
) {
  location.replace('/features.html' + location.hash);
} else {
  void setUpDownloads();
  const updateTeam = setupCheckout();
  setupField(updateTeam);
}
