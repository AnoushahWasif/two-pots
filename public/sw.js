// Keeps a copy of the app's own files so it opens without a connection. It never touches
// requests to Google, and money data isn't cached here (the app keeps that itself).
const CACHE = 'two-pots-files-2';

// The first visit loads its files before this worker is in charge, so fetch them again here.
async function saveApp() {
  const cache = await caches.open(CACHE);
  const page = await fetch('./', { cache: 'no-cache' });
  const files = [...(await page.clone().text()).matchAll(/(?:src|href)="([^"]+)"/g)].map((match) => match[1]);
  // addAll refuses the whole list if a file is in it twice, and the icon is.
  await cache.addAll([...new Set(files)]);
  await cache.put('./', page);
}

self.addEventListener('install', (event) => {
  event.waitUntil(saveApp().then(() => self.skipWaiting()));
});
self.addEventListener('activate', (event) => {
  const removeOld = caches.keys().then((names) => Promise.all(names.filter((name) => name !== CACHE).map((name) => caches.delete(name))));
  event.waitUntil(removeOld.then(() => self.clients.claim()));
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  const url = new URL(request.url);
  if (request.method !== 'GET' || url.origin !== self.location.origin) return;

  if (request.mode === 'navigate') {
    // The page is asked for without its query, so a shared bank message never reaches the web host.
    event.respondWith(
      fetch('./', { cache: 'no-cache' })
        .then(async (response) => {
          if (response.ok) await (await caches.open(CACHE)).put('./', response.clone());
          return response;
        })
        .catch(async () => (await caches.match('./')) ?? Response.error()),
    );
    return;
  }
  // Built files have a hash in their name, so a saved copy is never out of date. Others can change.
  if (!url.pathname.includes('/assets/')) {
    event.respondWith(fetch(request).catch(async () => (await caches.match(request)) ?? Response.error()));
    return;
  }
  event.respondWith(
    caches.match(request).then(
      (saved) =>
        saved ??
        fetch(request).then(async (response) => {
          if (response.ok) await (await caches.open(CACHE)).put(request, response.clone());
          return response;
        }),
    ),
  );
});
