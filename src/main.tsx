import { StrictMode, useSyncExternalStore } from 'react';
import { createRoot } from 'react-dom/client';
import App from './App';
import { getState, loadCfg, startSync, subscribe, SYNC_AVAILABLE, syncNow } from './sync/sync';
import './styles.css';

declare const __SINGLE_FILE__: boolean;

/** Remount the app when sync brings in data from another device, so every page reads it fresh. */
function Root() {
  const v = useSyncExternalStore(subscribe, () => getState().dataVersion);
  return <App key={v} />;
}

async function boot() {
  if (SYNC_AVAILABLE) {
    startSync();
    // Give the first pull a moment so the app opens with the other devices' data already in.
    if (loadCfg()) await Promise.race([syncNow(), new Promise((r) => setTimeout(r, 2500))]);
  }
  createRoot(document.getElementById('root')!).render(
    <StrictMode>
      <Root />
    </StrictMode>,
  );
}
boot();

// Online version: register a service worker so it works offline and can be installed as an app.
if (!__SINGLE_FILE__ && import.meta.env.PROD && 'serviceWorker' in navigator && location.protocol.startsWith('http')) {
  const link = document.createElement('link');
  link.rel = 'manifest';
  link.href = './manifest.webmanifest';
  document.head.appendChild(link);
  window.addEventListener('load', () => navigator.serviceWorker.register('./sw.js').catch(() => {}));
}
