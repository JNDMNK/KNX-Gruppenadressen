import { version } from '$app/env';
import { assets, immutable } from '$app/manifest';

const sw = self as unknown as ServiceWorkerGlobalScope;
const CACHE = `ga-planer-${version}`;
// App-Shell: gebaute Assets + statische Dateien; die API wird nie gecacht.
// Als absolute Pfade, damit der Vergleich mit url.pathname unten passt
const ASSETS = [...immutable, ...assets]
  .map(({ path }) => new URL(path, sw.location.href).pathname)
  .filter((p) => !p.endsWith('.png') || p.includes('icon-192'));

sw.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(CACHE)
      .then((cache) => cache.addAll([...ASSETS, '/']))
      .then(() => sw.skipWaiting()),
  );
});

sw.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => sw.clients.claim()),
  );
});

sw.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== sw.location.origin || url.pathname.startsWith('/api/')) return;

  // Navigationen: erst Netz, offline die gecachte App-Shell
  if (req.mode === 'navigate') {
    event.respondWith(fetch(req).catch(async () => (await caches.match('/')) ?? Response.error()));
    return;
  }

  // Statische Assets: Cache zuerst
  if (ASSETS.includes(url.pathname)) {
    event.respondWith(caches.match(url.pathname).then((r) => r ?? fetch(req)));
  }
});

// Web-Push: Benachrichtigung anzeigen (Admins: neue Anfragen, Nutzer: Antworten vom Support)
sw.addEventListener('push', (event) => {
  let data: { title?: string; body?: string; url?: string; tag?: string } = {};
  try {
    data = event.data?.json() ?? {};
  } catch {
    data = { body: event.data?.text() };
  }
  event.waitUntil(
    sw.registration.showNotification(data.title || 'GA-Planer', {
      body: data.body ?? '',
      icon: '/icons/icon-192.png',
      badge: '/icons/icon-192.png',
      tag: data.tag,
      data: { url: data.url || '/' },
    }),
  );
});

sw.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const raw = (event.notification.data as { url?: string } | null)?.url ?? '/';
  // Nur Pfade der eigenen App öffnen
  const target = new URL(
    raw.startsWith('/') && !raw.startsWith('//') ? raw : '/',
    sw.location.origin,
  );
  event.waitUntil(
    sw.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(async (list) => {
      const client = list.find((c) => new URL(c.url).origin === target.origin) as
        WindowClient | undefined;
      if (client) {
        await client.focus();
        return client.navigate(target.href).then(() => undefined);
      }
      await sw.clients.openWindow(target.href);
    }),
  );
});
