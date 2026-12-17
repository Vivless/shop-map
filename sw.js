// 把整个网页存在手机里：打开快，网址暂时连不上也能用。发布脚本会填入版本号和文件清单。
// 地图瓦片不归这里管，没有网络时底图会是空白。
const VERSION = '59724abdc506';
const FILES = ['./', 'style.css', 'app.js', 'data.js', 'hours.js', 'geo.js', 'basemap.json', 'manifest.webmanifest', 'icon-180.png', 'icon-512.png', 'vendor/maplibre-gl-worker.mjs', 'vendor/maplibre-gl.css', 'vendor/maplibre-gl.mjs', 'shops.enc'];

self.addEventListener('install', (e) => {
  self.skipWaiting();
  e.waitUntil(caches.open(VERSION).then((c) => c.addAll(FILES.map((f) => new Request(f, { cache: 'reload' })))));
});
self.addEventListener('activate', (e) => {
  e.waitUntil((async () => {
    for (const name of await caches.keys()) if (name !== VERSION) await caches.delete(name);
    await self.clients.claim();
  })());
});
self.addEventListener('fetch', (e) => {
  if (e.request.method !== 'GET' || !e.request.url.startsWith(self.registration.scope)) return;
  e.respondWith(caches.open(VERSION).then((c) => c.match(e.request, { ignoreSearch: true })).then((hit) => hit ?? fetch(e.request)));
});
