const CACHE = 'report-v5';
const SHELL = ['./', 'index.html', 'app.js', 'style.css', 'config.json', 'manifest.webmanifest', 'icons/icon-192.png'];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});

// 有網路用最新內容，沒網路用上次看過的
self.addEventListener('fetch', (e) => {
  if (e.request.method !== 'GET' || new URL(e.request.url).origin !== location.origin) return;
  e.respondWith((async () => {
    const cache = await caches.open(CACHE);
    try {
      const res = await fetch(e.request);
      if (res.ok) await cache.put(e.request, res.clone());
      return res;
    } catch {
      return (await cache.match(e.request)) ?? Response.error();
    }
  })());
});

self.addEventListener('push', (e) => {
  let n = {};
  try { n = e.data.json().notification; } catch { /* 內容壞掉時仍要顯示通知，否則 iOS 會取消訂閱 */ }
  e.waitUntil(self.registration.showNotification(n.title ?? '今天的產業報告好了', {
    body: n.body, silent: true, tag: n.tag, icon: 'icons/icon-192.png', data: { url: n.navigate ?? './' },
  }));
});

self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  const url = new URL(e.notification.data?.url ?? './', self.registration.scope).href;
  e.waitUntil((async () => {
    const [open] = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    if (open) { await open.navigate(url).catch(() => {}); return open.focus(); }
    return self.clients.openWindow(url);
  })());
});
