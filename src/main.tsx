import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';

import { demoStorage } from './data/demo';
import { Store } from './data/store';
import { App } from './ui/App';
import './ui/styles.css';

const query = new URLSearchParams(window.location.search);
const demo = query.has('demo');
const store = demo ? new Store(demoStorage(), undefined, true) : new Store(window.localStorage);

// Text shared from the phone's Messages app arrives as ?text=. Take it out of the address straight away.
const shared = query.get('text') ?? '';
if (shared) window.history.replaceState(null, '', window.location.pathname);

if (!demo) {
  void store.sync();
  const syncIfVisible = () => {
    if (document.visibilityState === 'visible') void store.sync();
  };
  document.addEventListener('visibilitychange', syncIfVisible);
  window.addEventListener('online', syncIfVisible);
  window.addEventListener('storage', store.refresh);
  window.setInterval(syncIfVisible, 60_000);
  if (import.meta.env.PROD && 'serviceWorker' in navigator) {
    void navigator.serviceWorker.register(`${import.meta.env.BASE_URL}sw.js`);
  }
  // Asks Chrome not to clear unsent changes when the device runs low on space.
  void navigator.storage?.persist?.();
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App store={store} shared={shared} />
  </StrictMode>,
);
