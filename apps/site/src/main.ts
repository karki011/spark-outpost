import './site.ts';
import './styles/home.css';
import './styles/checkout.css';
import './styles/field.css';
import { setupCheckout } from './features/checkout.ts';
import { setupField } from './features/field.ts';

if (
  /^#(agents|delegation|threads|ship|follow-up|browser|mac|calendar|connectors|phone|privacy|more)$/.test(
    location.hash,
  )
) {
  location.replace('/features.html' + location.hash);
} else {
  const updateTeam = setupCheckout();
  setupField(updateTeam);
}
