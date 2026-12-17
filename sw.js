// 把整个网页存在手机里：打开快，网址暂时连不上也能用。发布脚本会填入版本号，以及每个文件的校验值。
// 地图瓦片不归这里管，没有网络时底图会是空白。
const VERSION = '3917b27153ea';
const FILES = {
  "./": "YwwUhmhVB8uLpi3DiXZZgUFwdjrtC6OIXWzHqRIjFr8=",
  "style.css": "lZOWy0pQVV0BYXD/wNEJqtukHY5hMOoCNRsFZcpBASQ=",
  "app.js": "TM3i4vNuRz6QPKhUga14f3jmpr8gmLZPHdqia0hBjQI=",
  "data.js": "ymiixkIQAJp489Hdv7C3YN+7DDJAVK6XgyyHXTPKTC4=",
  "hours.js": "p+oZNjvleO6LQzpU9Y/GPjeDTJ2CoA0K7epUgfMqzIc=",
  "geo.js": "x2iA6XBbygGPSjWluJIrHwiXvXirOMLsOD8gzeP6a2Y=",
  "basemap.json": "P2+XpXb/BPQlbocB/40ewge8p3XNPWd7xgeMc85CNso=",
  "manifest.webmanifest": "Y/m/CFQHcyKfbAP+IUPRSDnDi+wVYxGCXUUeWQZt80o=",
  "icon-180.png": "XeNCdMPUUktvsTYnpZvTV2WQ3VUaCYxpFEYxJM5P7ps=",
  "icon-512.png": "JkdjQTA5PcDv7xBCqS4TqmSVamBNLKSKbLRgX/Dp/V4=",
  "vendor/maplibre-gl-worker.mjs": "FFMa/tDZFu4RrjPWviVaDtgV5wX0IVz3v3QshxKQ+FA=",
  "vendor/maplibre-gl.css": "arEplsNTFLFLLV/bChUbxAwgqUo7jvAhKMjoIgLObPI=",
  "vendor/maplibre-gl.mjs": "aaq9drjxLA6iOte6oaokUL8Dd5JgwnzsGEwX2yVGjbw=",
  "shops.enc": "snVqXxiBUWqHR3BsdBIzPgumctQ44L5rsBWbcv3Y8P4="
};

// 更新时逐个核对校验值，有一个文件还是旧的就整体放弃，下次打开再试，免得新旧混在一起
async function install() {
  const got = await Promise.all(Object.entries(FILES).map(async ([path, sum]) => {
    const res = await fetch(path, { cache: 'reload' });
    if (!res.ok) throw new Error(`${path} ${res.status}`);
    const hash = new Uint8Array(await crypto.subtle.digest('SHA-256', await res.clone().arrayBuffer()));
    if (btoa(String.fromCharCode(...hash)) !== sum) throw new Error(`${path} 还不是新版本`);
    return [path, res];
  }));
  const cache = await caches.open(VERSION);
  await Promise.all(got.map(([path, res]) => cache.put(path, res)));
  await self.skipWaiting();
}
self.addEventListener('install', (e) => e.waitUntil(install()));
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
