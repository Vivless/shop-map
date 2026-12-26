// 把整个网页存在手机里：打开快，网址暂时连不上也能用。发布脚本会填入版本号，以及每个文件的校验值。
// 地图瓦片不归这里管，没有网络时底图会是空白。
const CACHE_PREFIX = 'shop-map-';
const LEGACY_VERSION = '26cdbdd3963b';
const VERSION = `${CACHE_PREFIX}3dcd0778b326`;
const FILES = {
  "./": "ZlvyhwLoqGtc9ddHchw/V9BtBx43UgUcOBmffPJ+RZk=",
  "style.css": "y1FahmjBjHwQ87oly7VIrsdNeDUVYx1Y/OC/UUOBnXs=",
  "app.js": "jHYEWSMllA5XcYoLQ0c75KBc7rGsptcx9dOMWtLTeI0=",
  "map.js": "XIONCCM53LDsE5g/6M/+8iX8BxZHmu9xsUokJei7WEY=",
  "pins.js": "5uAA7GUbrrXr7F/3jOgvPtRWnHVEPlkYYEOAXQKE290=",
  "data.js": "mzqZPJJJJYVMGMeU14kiJhMvfnZ9rWA4CDOGX/bQyDg=",
  "hours.js": "hWru8KbY91SDRHWTKM5Tw18+WjLp00CvfDR8AnA/JfU=",
  "geo.js": "WVocGeTxerprwpysO4XHwqQ/ECNVu0ue2+DlLiI6McI=",
  "manifest.webmanifest": "mhj6o2TFmkXlmskM2fiE7E+ffyIMjGTQ//Y6onh05bI=",
  "icon-180.png": "3lva+/hN8hpkJZbyUxntcZ2gIaPoAawAoB6g8/vX87Q=",
  "icon-512.png": "lwuyo3EFBf1UXEg1MyFZ0DgOPVjFaG4LLKiHCgPnc50=",
  "data.enc": "Oem31hIXnLVYndt0FgcZnQqiItxwdd//YllMW1dksBw="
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
    for (const name of await caches.keys()) {
      if (name === LEGACY_VERSION || (name.startsWith(CACHE_PREFIX) && name !== VERSION)) await caches.delete(name);
    }
    await self.clients.claim();
  })());
});
self.addEventListener('fetch', (e) => {
  if (e.request.method !== 'GET' || !e.request.url.startsWith(self.registration.scope)) return;
  e.respondWith(caches.open(VERSION).then((c) => c.match(e.request, { ignoreSearch: true })).then((hit) => hit ?? fetch(e.request)));
});
