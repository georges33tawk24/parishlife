/* The members portal's entry: its styles, then the shell, which signs someone in and draws the
   screen for the route; and the service worker, which answers with a short "You are offline" page when there is no connection. */
import '../lib/stale-build.js';
import { createRoot } from 'react-dom/client';
import '../styles/pages/portal.css';
import { Portal } from './shell/Portal.jsx';

createRoot(document.getElementById('root')).render(<Portal />);

/* Opened without a connection, the portal says so (public/sw.js); the public pages register the same worker. Checked in Firefox by
   e2e/firefox-portal.spec.mjs on GitHub. Without the worker (blocked, an untrusted certificate) the portal works the same. */
if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost'))
  addEventListener('load', () => navigator.serviceWorker.register('/sw.js').catch(() => {}));
