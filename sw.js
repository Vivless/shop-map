// 把整个网页存在手机里：打开快，网址暂时连不上也能用。发布脚本会填入版本号，以及每个文件的校验值。
// 地图瓦片不归这里管，没有网络时底图会是空白。
const VERSION = '26cdbdd3963b';
const FILES = {
  "./": "yiO4rdnFrKh/5MQkjo9OxCkjLvf1gelsB93M6fjt+TE=",
  "style.css": "RbF/aYoNh0i3UctZv8bjr0e8Z1ZLoNWYxYp7J5XPqo0=",
  "app.js": "b8/mfWL5qUEYI3ofGRyxJyc0GqnLpjqWbZRjH7Vx+oU=",
  "map.js": "kdrb5Z/dq9ke2BM1NeSKUKBmpfQLA6+1R+jhquiOGb8=",
  "pins.js": "kvz6xRE3R94yieulwkOXWFaBWDtoxmBuBwnSFfRHhmo=",
  "data.js": "mzqZPJJJJYVMGMeU14kiJhMvfnZ9rWA4CDOGX/bQyDg=",
  "hours.js": "p+oZNjvleO6LQzpU9Y/GPjeDTJ2CoA0K7epUgfMqzIc=",
  "geo.js": "WVocGeTxerprwpysO4XHwqQ/ECNVu0ue2+DlLiI6McI=",
  "manifest.webmanifest": "mhj6o2TFmkXlmskM2fiE7E+ffyIMjGTQ//Y6onh05bI=",
  "icon-180.png": "3lva+/hN8hpkJZbyUxntcZ2gIaPoAawAoB6g8/vX87Q=",
  "icon-512.png": "lwuyo3EFBf1UXEg1MyFZ0DgOPVjFaG4LLKiHCgPnc50=",
  "data.enc": "8Cj/cvjsXvd+t2rStxs+3aGKouYizOqrb+yhfcvZNzk="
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
