// 把整个网页存在手机里：打开快，网址暂时连不上也能用。发布脚本会填入版本号，以及每个文件的校验值。
// 地图瓦片不归这里管，没有网络时底图会是空白。
const VERSION = 'b27fe7a37216';
const FILES = {
  "./": "THwyb8lXsBjChLCNVRKXZ8UiUuQVaC2i3Ll/mksVc8c=",
  "style.css": "UADh+3+b6DqZEMxEOm4lF8p7HFkfrgxOQzPPOxxCmIk=",
  "app.js": "Um5W/cpE5nfFAd0nMVxdSa+LecUQYmMIwUzMmagLUXU=",
  "map.js": "k1wN67Jx93Q03ozOFuJm4O9T2AZ1xTYy+cIY0ZanVRc=",
  "pins.js": "uu5w6POxb8FqXW8x6eD+OQ/ZqNivgnC6NKT0dUBjdg0=",
  "data.js": "mzqZPJJJJYVMGMeU14kiJhMvfnZ9rWA4CDOGX/bQyDg=",
  "hours.js": "p+oZNjvleO6LQzpU9Y/GPjeDTJ2CoA0K7epUgfMqzIc=",
  "geo.js": "WVocGeTxerprwpysO4XHwqQ/ECNVu0ue2+DlLiI6McI=",
  "manifest.webmanifest": "Y/m/CFQHcyKfbAP+IUPRSDnDi+wVYxGCXUUeWQZt80o=",
  "icon-180.png": "XeNCdMPUUktvsTYnpZvTV2WQ3VUaCYxpFEYxJM5P7ps=",
  "icon-512.png": "JkdjQTA5PcDv7xBCqS4TqmSVamBNLKSKbLRgX/Dp/V4=",
  "data.enc": "Ilms87/m8P+80P4bqRI8DYCoaH40qMIcjhh8c5y52Qs="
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
