// Only for one thing: files sent here from another app's share menu (Android, site installed like an app). They arrive
// as a form; this keeps them in the browser and opens the page that asks where to put them. Nothing else is touched,
// and nothing is kept for offline use.
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()));

const store = (record) =>
  new Promise((ok, no) => {
    const open = indexedDB.open('aurora-incoming', 1);
    open.onupgradeneeded = () => open.result.createObjectStore('files');
    open.onerror = () => no(open.error);
    open.onsuccess = () => {
      const tx = open.result.transaction('files', 'readwrite');
      tx.objectStore('files').put(record, 'now');
      tx.oncomplete = () => (open.result.close(), ok());
      tx.onerror = () => (open.result.close(), no(tx.error));
    };
  });

self.addEventListener('fetch', (e) => {
  if (e.request.method !== 'POST' || new URL(e.request.url).pathname !== '/share-target') return;
  e.respondWith(
    (async () => {
      try {
        const form = await e.request.formData();
        const files = form.getAll('files').filter((f) => typeof f !== 'string');
        const text = ['title', 'text', 'url'].map((k) => form.get(k)).filter((v) => typeof v === 'string' && v.trim()).join('\n');
        await store({ files, text, at: Date.now() });
        return Response.redirect('/incoming', 303);
      } catch {
        return Response.redirect('/incoming?failed=1', 303);
      }
    })(),
  );
});
