import { Map as GLMap, Marker, AttributionControl } from './vendor/maplibre-gl.mjs';
import { status } from './hours.js';
import { toWgs, metres } from './geo.js';
import { load, PUBLISHED } from './data.js';

const $ = (id) => document.getElementById(id);
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

const CATS = {
  吃饭: { color: '#d9483b', path: 'M8 3v6a2.5 2.5 0 0 0 5 0V3M10.500 3v18M17.500 21V3c-2 1-3 3.500-3 6.500S15.500 14 17.500 14' },
  粉面小吃: { color: '#c97a08', path: 'M3 11h18c0 4-2.500 7-5.500 8.500h-7C5.500 18 3 15 3 11zM10 7.500 19 3M14 7.500l6-2' },
  咖啡甜品: { color: '#0b7a75', path: 'M5 9h11v6a4 4 0 0 1-4 4H9a4 4 0 0 1-4-4zM16 10.500h1a2.500 2.500 0 0 1 0 5h-1M8.500 3v2.500M12.500 3v2.500' },
  喝酒: { color: '#6a4fc4', path: 'M4 4h16l-8 9zM12 13v7M8 20h8' },
};
const icon = (cat) => `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="${CATS[cat].path}"/></svg>`;

const shops = (await load()).map((s) => ({ ...s, at: s.loc && toWgs(s.loc) }));
const byId = Object.fromEntries(shops.map((s) => [s.id, s]));
const placed = shops.filter((s) => s.at);
for (const s of shops) {
  s.text = [s.name, s.alias, s.city, s.cat, s.addr, s.tip, ...(s.dishes ?? [])].filter(Boolean).join(' ').toLowerCase();
}

const store = {
  read: (key, empty) => { try { return JSON.parse(localStorage.getItem(key)) ?? empty; } catch { return empty; } },
  write: (key, value) => { try { localStorage.setItem(key, JSON.stringify(value)); return true; } catch { return false; } },
};
const been = new Set(store.read('been', []));
const ui = { cat: null, openNow: false, q: '', me: null, sel: null, snap: 'peek', back: 'peek', city: '海口' };

/* ---------- 地图 ---------- */
const area = (list) => {
  const mid = (k) => list.map((s) => s.at[k]).sort((a, b) => a - b);
  const [x, y] = [mid(0), mid(1)];
  const cut = list.length > 20 ? 0.12 : 0; // 店多的城市去掉最偏的一成，开场不至于缩得太小
  const pick = (v, f) => v[Math.round((v.length - 1) * f)];
  return [[pick(x, cut), pick(y, cut)], [pick(x, 1 - cut), pick(y, 1 - cut)]];
};
const last = store.read('last', null); // 上次定位到的地方，开场先用它，等新位置来了再校正
const middle = (k) => placed.map((s) => s.at[k]).sort((a, b) => a - b)[placed.length >> 1];
const START = { center: last ?? [middle(0), middle(1)], zoom: last ? 15.8 : 14.8 }; // 从没定位过就先看收藏的中间地带

const map = new GLMap({
  container: 'map', style: 'basemap.json', ...START, minZoom: 3, maxZoom: 19, attributionControl: false,
  dragRotate: false, pitchWithRotate: false, touchPitch: false,
  localIdeographFontFamily: '"PingFang SC","Noto Sans SC","Microsoft YaHei",sans-serif',
});
map.touchZoomRotate.disableRotation();
map.addControl(new AttributionControl({ compact: true }), 'bottom-left');

function badge(cat, near) {
  const { color, path } = CATS[cat];
  const px = 3;
  const c = document.createElement('canvas');
  c.width = c.height = 34 * px;
  const g = c.getContext('2d');
  g.scale(px, px);
  g.shadowColor = 'rgb(0 0 0 / .25)'; g.shadowBlur = 3 * px; g.shadowOffsetY = px;
  g.beginPath(); g.arc(17, 17, 14, 0, 7); g.fillStyle = '#fff'; g.fill();
  g.shadowColor = 'transparent';
  g.beginPath(); g.arc(17, 17, near ? 12.6 : 12.5, 0, 7);
  if (near) { g.strokeStyle = color; g.lineWidth = 1.4; g.setLineDash([3, 2.2]); g.stroke(); g.setLineDash([]); } else { g.fillStyle = color; g.fill(); }
  g.translate(9, 9); g.scale(16 / 24, 16 / 24);
  g.strokeStyle = near ? color : '#fff'; g.lineWidth = 2.2; g.lineCap = g.lineJoin = 'round';
  g.stroke(new Path2D(path));
  return { image: g.getImageData(0, 0, c.width, c.height), px };
}

const features = (list) => ({
  type: 'FeatureCollection',
  features: list.filter((s) => s.at).map((s) => ({
    type: 'Feature', geometry: { type: 'Point', coordinates: s.at },
    properties: { id: s.id, name: s.name.replace(/\s*[（(][^（(]*店[)）]$/, ''), color: CATS[s.cat].color, icon: s.cat + (s.near ? '近' : ''), dim: been.has(s.id) || !!s.shut },
  })),
});

// 等样式就绪即可，不等瓦片；店名要联网取字体，单独放一个数据源，免得字体没到时连标记也不显示
const ready = new Promise((ok) => map.once('style.load', ok)).then(() => {
  for (const cat in CATS) {
    for (const near of [false, true]) {
      const { image, px } = badge(cat, near);
      map.addImage(cat + (near ? '近' : ''), image, { pixelRatio: px });
    }
  }
  for (const id of ['shops', 'labels']) map.addSource(id, { type: 'geojson', data: features(placed) });
  const label = {
    'text-field': ['get', 'name'], 'text-font': ['Noto Sans Regular'], 'text-size': 12, 'text-max-width': 8,
    'text-variable-anchor': ['left', 'right', 'top', 'bottom'], 'text-radial-offset': 1.35, 'text-justify': 'auto',
  };
  const halo = { 'text-color': '#182326', 'text-halo-color': '#fff', 'text-halo-width': 1.6 };
  const fade = ['case', ['get', 'dim'], 0.45, 1];
  map.addLayer({ id: 'dots', type: 'circle', source: 'shops', maxzoom: 14.6, paint: {
    'circle-color': ['get', 'color'], 'circle-radius': ['interpolate', ['linear'], ['zoom'], 9, 3.5, 14.6, 6.5],
    'circle-stroke-color': '#fff', 'circle-stroke-width': 1.5, 'circle-opacity': fade } });
  // 店名单独放在图标下面一层：图标先占位，店名再找空地，就不会压在别家的图标上
  map.addLayer({ id: 'names', type: 'symbol', source: 'labels', minzoom: 15, layout: label, paint: { ...halo, 'text-opacity': fade } });
  map.addLayer({ id: 'icons', type: 'symbol', source: 'shops', minzoom: 14.6, layout: {
    'icon-image': ['get', 'icon'], 'icon-allow-overlap': true, 'icon-size': ['interpolate', ['linear'], ['zoom'], 14.6, 0.55, 17, 0.95] },
  paint: { 'icon-opacity': fade } });
  const none = ['==', ['get', 'id'], ''];
  map.addLayer({ id: 'pickedName', type: 'symbol', source: 'labels', filter: none, layout: {
    ...label, 'text-size': 14, 'text-radial-offset': 1.6, 'text-font': ['Noto Sans Bold'], 'text-allow-overlap': true }, paint: halo });
  map.addLayer({ id: 'picked', type: 'symbol', source: 'shops', filter: none, layout: {
    'icon-image': ['get', 'icon'], 'icon-allow-overlap': true, 'icon-ignore-placement': true, 'icon-size': 1.35 } });
});

map.once('load', () => document.querySelector('.maplibregl-ctrl-attrib')?.classList.remove('maplibregl-compact-show')); // 版权信息先收成小按钮

const layers = ['dots', 'icons', 'names', 'picked', 'pickedName'];
map.on('click', (e) => {
  $('cities').hidden = true;
  $('q').blur();
  if (!map.getLayer('picked')) return;
  const { x, y } = e.point;
  const hits = map.queryRenderedFeatures([[x - 14, y - 14], [x + 14, y + 14]], { layers });
  const far = (f) => { const p = map.project(byId[f.properties.id].at); return (p.x - x) ** 2 + (p.y - y) ** 2; };
  const hit = hits.sort((a, b) => far(a) - far(b))[0];
  if (hit) go(hit.properties.id);
  else if (ui.sel) go('');
  else if (ui.snap !== 'peek') snap('peek');
});
map.on('moveend', () => { if (!ui.sel && !ui.q) renderList(); });

/* ---------- 列表 ---------- */
const origin = () => ui.me ?? map.getCenter().toArray();
let from = null; // 搜索期间固定用开始搜索时的位置排序，看完一家回来顺序不变
const passes = (s) => (!ui.cat || s.cat === ui.cat) && (!ui.openNow || (!s.shut && status(s.hours)?.open));

function matches(filtered = true) {
  const words = ui.q.toLowerCase().split(/\s+/).filter(Boolean);
  const here = ui.q ? from : origin();
  const list = shops.filter((s) => (!filtered || passes(s)) && words.every((w) => s.text.includes(w)));
  const rank = (s) => (words.length && (s.name + (s.alias ?? '')).toLowerCase().includes(words[0]) ? 0 : 1);
  return list.map((s) => ({ s, d: s.at ? metres(here, s.at) : Infinity }))
    .sort((a, b) => rank(a.s) - rank(b.s) || a.d - b.d || 0);
}

function inView(at) {
  const p = map.project(at);
  return p.x > 0 && p.x < innerWidth && p.y > $('top').getBoundingClientRect().bottom && p.y < innerHeight - heights().peek;
}

const km = (d) => (d < 950 ? `${Math.max(10, Math.round(d / 10) * 10)} 米` : `${(d / 1000).toFixed(d < 9950 ? 1 : 0)} 公里`);

function state(s) {
  if (s.shut) return { cls: 'is-shut', text: s.shut, more: '' };
  if (!s.at) return { cls: '', text: '还没定位', more: '' };
  const now = status(s.hours);
  if (!now) return null;
  return { cls: now.soon ? 'is-soon' : now.open ? 'is-open' : '', text: now.text, more: now.more };
}

function row({ s, d }) {
  const st = state(s);
  const place = s.near ? `在${s.near}` : s.addr;
  const line = [st && `<span class="${st.cls}">${esc(st.text)}</span>`, st?.more && esc(st.more), place && esc(place)].filter(Boolean).join(' · ');
  return `<button type="button" class="row${been.has(s.id) ? ' done' : ''}" data-id="${esc(s.id)}">
    <span class="ico${s.at ? (s.near ? ' near' : '') : ' none'}" style="--c:${CATS[s.cat].color}">${icon(s.cat)}</span>
    <span class="t"><strong>${esc(s.name)}</strong><small>${line || esc(s.cat)}</small></span>
    ${ui.me && s.at ? `<span class="d">${km(d)}</span>` : ''}</button>`;
}

let drawn = ''; // 内容没变就不重画，免得打断正在进行的滑动
function draw(head, body, top) {
  if (head + body === drawn) return;
  drawn = head + body;
  $('head').innerHTML = head;
  $('body').innerHTML = body;
  $('body').scrollTop = top;
}

function renderList(top = 0) {
  const all = matches();
  let list = all;
  let title;
  if (ui.q) title = all.length ? `找到 <b>${all.length}</b> 家` : '没有找到';
  else {
    list = all.filter((m) => m.s.at && inView(m.s.at));
    title = list.length ? `这一带 <b>${list.length}</b> 家` : '这一带没有收藏';
  }
  const head = `<h1>${title}</h1>${list.length > 1 && ui.me ? '<span>离我最近的在前</span>' : ''}`;
  let html = list.map(row).join('');
  if (!list.length) {
    const next = !ui.q && all.find((m) => m.s.at);
    const hidden = ui.q && (ui.cat || ui.openNow) ? matches(false).length : 0;
    html = `<div class="empty">${next ? `最近的是<button type="button" class="link" data-id="${esc(next.s.id)}">${esc(next.s.name)}</button>${ui.me ? km(next.d) : ''}`
      : hidden ? `按现在的筛选没有，全部店里有 ${hidden} 家。<button type="button" class="link" data-all>去掉筛选</button>`
      : ui.q ? '换个词试试，比如“咖啡”“粉汤”。' : '把上面的筛选去掉再看看。'}</div>`;
  }
  draw(head, html, top);
}

/* ---------- 详情 ---------- */
function links(s) {
  if (!s.at) return { url: `https://uri.amap.com/search?keyword=${encodeURIComponent(s.name)}&city=${encodeURIComponent(s.city)}&callnative=1`, text: '在高德里搜' };
  const walk = ui.me && metres(ui.me, s.at) <= 1500;
  return { url: `https://uri.amap.com/navigation?to=${s.loc.join(',')},${encodeURIComponent(s.name)}&mode=${walk ? 'walk' : 'car'}&coordinate=gaode&callnative=1`, text: walk ? '走路过去' : '导航' };
}

function renderDetail(s, top = 0) {
  const st = state(s);
  const d = ui.me && s.at ? km(metres(ui.me, s.at)) : '';
  const facts = [st && `<b class="${st.cls}">${esc(st.text)}</b>`, st?.more && esc(st.more), d && `离我 ${d}`].filter(Boolean).join(' · ');
  const about = [esc(s.cat), s.cost && `人均 ${s.cost} 元`, s.rating && `高德 ${s.rating} 分`].filter(Boolean).join(' · ');
  const go1 = links(s);
  const notes = [
    s.near && `高德上没有这家店，标记定在${s.near}，到了附近再找一下。`,
    !s.at && '这家还没查到位置，所以地图上没有。',
    s.check && `${s.check}。`,
  ].filter(Boolean);
  // 原始备注里的“营业参考”归到营业时间，和高德写的一样就不重复显示
  const tips = (s.tip ?? '').split(/[；。]/).filter(Boolean);
  const digits = (t) => t.replace(/\D/g, '');
  const noted = tips.filter((t) => t.startsWith('营业参考')).map((t) => t.slice(4)).filter((t) => /休|周/.test(t) || digits(t) !== digits(s.hours ?? ''));
  const tip = tips.filter((t) => !t.startsWith('营业参考')).join('；');
  const sec = (t, lines) => (lines?.length ? `<div class="sec"><h2>${t}</h2>${lines.map((l) => `<p>${esc(l)}</p>`).join('')}</div>` : '');
  const head = `<h1 class="name">${esc(s.name)}</h1><button id="close" type="button" aria-label="关闭"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="m6 6 12 12M18 6 6 18"/></svg></button>`;
  draw(head, `<div class="detail">
    ${facts ? `<p class="meta">${facts}</p>` : ''}<p class="meta">${about}</p>
    <div class="acts"><a class="go" href="${esc(go1.url)}" target="_blank" rel="noopener"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M20 4 3.500 10.800l7 2.700 2.700 7z"/></svg>${go1.text}</a>
    <button type="button" class="been" aria-pressed="${been.has(s.id)}">去过</button></div>
    ${notes.length ? `<p class="note">${esc(notes.join(''))}</p>` : ''}
    ${sec('招牌', s.dishes)}${sec('备注', tip && [tip])}
    ${s.addr ? `<div class="sec addr"><div><h2>地址</h2><p>${esc(s.addr)}</p></div><button type="button" id="copy">复制</button></div>` : ''}
    ${sec('停车', s.parking && [s.parking])}
    ${sec('营业时间', [...(s.hours?.split('；') ?? []), ...noted.map((t) => `你记的是 ${t}`)])}</div>`, top);
}

/* ---------- 选中、返回：用网址里的 # 记录，手机的返回手势就能关掉详情 ---------- */
let follow = !location.hash; // 地图跟着我走；拖动、缩放、搜索、选城市、看某家店时停下
let pushed = false;
function go(id) {
  if (id && ui.sel) location.replace(`#${encodeURIComponent(id)}`);
  else if (id) { pushed = true; location.hash = encodeURIComponent(id); }
  else if (pushed) { pushed = false; history.back(); }
  else { history.replaceState(null, '', location.pathname); route(); }
}
async function route() {
  const s = byId[decodeURIComponent(location.hash.slice(1))];
  const was = ui.sel;
  ui.sel = s?.id ?? null;
  $('cities').hidden = true;
  if (s) {
    if (!was) { ui.back = ui.snap; ui.top = $('body').scrollTop; } // 关掉详情后，列表回到打开前的高度和位置
    follow = false;
    $('q').blur(); renderDetail(s); snap('detail');
  } else { renderList(was && ui.q ? ui.top : 0); snap(was ? ui.back : ui.snap); }
  await ready;
  if (ui.sel !== (s?.id ?? null)) return;
  for (const l of ['picked', 'pickedName']) map.setFilter(l, ['==', ['get', 'id'], s?.id ?? '']);
  for (const l of ['icons', 'names']) map.setFilter(l, ['!=', ['get', 'id'], s?.id ?? '']);
  if (s?.at) map.easeTo({ center: s.at, zoom: Math.max(map.getZoom(), 16), offset: [0, ($('top').offsetHeight - shown) / 2 + 8], duration: 450 });
}
addEventListener('hashchange', route);

/* ---------- 抽屉 ---------- */
const sheet = $('sheet');
let shown = 0;
function heights() {
  const full = innerHeight - $('top').offsetTop - 54;
  const safe = parseFloat(getComputedStyle($('body')).paddingBottom) - 16;
  return { peek: 118 + safe, half: Math.round(innerHeight * 0.5), full };
}
function place(h) {
  shown = h;
  const root = document.documentElement.style;
  root.setProperty('--full', `${heights().full}px`);
  root.setProperty('--peek', `${heights().peek}px`);
  root.setProperty('--shown', `${h}px`);
  $('locate').classList.toggle('away', h > innerHeight * 0.72);
}
function snap(name) {
  const h = heights();
  ui.snap = name;
  sheet.dataset.snap = name;
  place(name === 'detail' ? Math.min(h.full, Math.max(h.peek, Math.min($('grip').offsetHeight + $('body').firstElementChild.offsetHeight + 16, innerHeight * 0.56))) : h[name]);
}

let drag = null;
let dragged = false;
sheet.addEventListener('click', (e) => { if (dragged) e.stopPropagation(); }, true);
sheet.addEventListener('pointerdown', (e) => {
  if (e.button || (ui.snap !== 'peek' && !e.target.closest('#grip')) || e.target.closest('#close')) return;
  drag = { y: e.clientY, h: shown, t: e.timeStamp, moved: false, id: e.pointerId };
});
addEventListener('pointermove', (e) => {
  if (!drag || e.pointerId !== drag.id) return;
  const dy = drag.y - e.clientY;
  if (!drag.moved && Math.abs(dy) < 6) return;
  if (!drag.moved) { drag.moved = true; sheet.classList.add('dragging'); $('locate').classList.add('dragging'); }
  place(Math.max(80, Math.min(heights().full, drag.h + dy)));
});
const drop = (e) => {
  if (!drag || e.pointerId !== drag.id) return;
  const { moved, y, t } = drag;
  drag = null;
  if (!moved) return;
  sheet.classList.remove('dragging'); $('locate').classList.remove('dragging');
  dragged = true; // 松手后浏览器还会补一个 click，别当成点了店铺
  setTimeout(() => { dragged = false; }, 50);
  const speed = (y - e.clientY) / Math.max(1, e.timeStamp - t); // 像素/毫秒，向上为正
  const h = heights();
  const stops = ui.sel ? ['detail', 'full'] : ['peek', 'half', 'full'];
  const aim = shown + speed * 160;
  if (ui.sel && aim < heights().peek + 40) return go('');
  const at = (n) => (n === 'detail' ? innerHeight * 0.5 : h[n]);
  snap(stops.reduce((a, b) => (Math.abs(at(b) - aim) < Math.abs(at(a) - aim) ? b : a)));
};
addEventListener('pointerup', drop);
addEventListener('pointercancel', (e) => { // 被系统手势打断，恢复原来的高度
  if (!drag || e.pointerId !== drag.id) return;
  drag = null;
  sheet.classList.remove('dragging'); $('locate').classList.remove('dragging');
  snap(ui.snap);
});
$('grip').addEventListener('click', () => { if (!ui.sel) snap(ui.snap === 'peek' ? 'half' : 'peek'); });

$('body').addEventListener('click', async (e) => {
  const id = e.target.closest('[data-id]')?.dataset.id;
  if (id) return go(id);
  if (e.target.closest('[data-all]')) { ui.cat = null; ui.openNow = false; return filter(); }
  if (e.target.closest('.been')) {
    been[been.has(ui.sel) ? 'delete' : 'add'](ui.sel);
    if (!store.write('been', [...been])) toast('浏览器不让保存，关掉页面后“去过”会丢失');
    e.target.closest('.been').setAttribute('aria-pressed', been.has(ui.sel));
    refreshMap();
  }
  if (e.target.closest('#copy')) {
    const s = byId[ui.sel];
    try { await navigator.clipboard.writeText(`${s.name} ${s.addr}`); toast('地址已复制'); } catch { toast('复制不了，长按地址可以选中'); }
  }
});
$('head').addEventListener('click', (e) => { if (e.target.closest('#close')) { e.stopPropagation(); go(''); } });

/* ---------- 搜索、筛选、城市 ---------- */
const refreshMap = () => ready.then(() => {
  const data = features(ui.q ? matches().map((m) => m.s) : shops.filter(passes));
  for (const id of ['shops', 'labels']) map.getSource(id).setData(data);
});
function refresh() { if (ui.sel) go(''); refreshMap(); renderList(); }

$('chips').innerHTML = `<button type="button" data-open aria-pressed="false">营业中</button>${
  Object.entries(CATS).map(([c, v]) => `<button type="button" data-cat="${c}" aria-pressed="false" style="--c:${v.color}">${c}</button>`).join('')}`;
$('chips').addEventListener('click', (e) => {
  const b = e.target.closest('button');
  if (!b) return;
  if ('open' in b.dataset) ui.openNow = !ui.openNow; else ui.cat = ui.cat === b.dataset.cat ? null : b.dataset.cat;
  filter();
});
function filter() {
  for (const c of $('chips').children) c.setAttribute('aria-pressed', 'open' in c.dataset ? ui.openNow : c.dataset.cat === ui.cat);
  refresh();
}

const fit = (list) => list.length && map.fitBounds(area(list), { padding: { top: 120, bottom: Math.min(shown, innerHeight * 0.45) + 24, left: 40, right: 40 }, maxZoom: 16, duration: 600 });
let typing;
$('q').addEventListener('input', () => {
  const had = ui.q;
  ui.q = $('q').value.trim();
  ui.back = ui.q ? 'full' : 'peek'; // 正看着某家店时开始搜索，详情关掉后要露出结果
  if (!had) from = origin();
  follow = false;
  $('clear').hidden = !$('q').value;
  refresh();
  if (ui.q) snap('full'); else if (had) snap('peek');
  clearTimeout(typing);
  typing = setTimeout(() => { if (ui.q) fit(matches().map((m) => m.s).filter((s) => s.at)); }, 400);
});
$('q').addEventListener('keydown', (e) => { if (e.key === 'Enter') { $('q').blur(); snap('half'); } });
$('q').addEventListener('focus', () => { $('cities').hidden = true; if (ui.q) snap('full'); });
$('clear').addEventListener('click', () => { $('q').value = ''; $('q').dispatchEvent(new Event('input')); });

const cities = [...new Set(placed.map((s) => s.city))].map((c) => [c, placed.filter((s) => s.city === c)]).sort((a, b) => b[1].length - a[1].length);
$('city').addEventListener('click', () => {
  const box = $('cities');
  box.innerHTML = cities.map(([c, l]) => `<button type="button" data-city="${c}" aria-current="${c === ui.city}">${c}<small>${l.length}</small></button>`).join('');
  box.hidden = !box.hidden;
  $('city').setAttribute('aria-expanded', !box.hidden);
});
$('cities').addEventListener('click', (e) => {
  const c = e.target.closest('[data-city]')?.dataset.city;
  if (!c) return;
  if (ui.q) { $('q').value = ''; ui.q = ''; $('clear').hidden = true; }
  $('cities').hidden = true;
  follow = false;
  refresh();
  snap('peek');
  ui.city = c; $('cityName').textContent = c;
  fit(placed.filter((s) => s.city === c));
});
map.on('moveend', () => { // 左上角的城市跟着地图走
  const c = map.getCenter().toArray();
  const near = placed.reduce((a, b) => (metres(c, b.at) < metres(c, a.at) ? b : a));
  ui.city = metres(c, near.at) < 60000 ? near.city : null;
  $('cityName').textContent = ui.city ?? '选城市';
});

/* ---------- 定位：一打开就到我自己的位置，没动过地图就一直跟着我 ---------- */
let dot;
let centred = null; // 上次把地图移到了哪
let watching = false;
const canLocate = isSecureContext && 'geolocation' in navigator;

function moveTo(duration = 600) {
  centred = ui.me;
  map.easeTo({ center: ui.me, zoom: Math.max(map.getZoom(), 15.5), offset: [0, ($('top').offsetHeight - Math.min(shown, innerHeight * 0.6)) / 2], duration });
}
function onFix({ coords }) {
  const first = !ui.me;
  ui.me = [coords.longitude, coords.latitude];
  store.write('last', ui.me);
  $('locate').classList.add('on');
  if (dot) dot.setLngLat(ui.me);
  else { const el = document.createElement('div'); el.className = 'me'; dot = new Marker({ element: el }).setLngLat(ui.me).addTo(map); }
  if (first) { $('toast').classList.remove('show'); from = ui.me; }
  // 第一次用时直接跳过去，免得先闪过别的城市
  if (follow && !ui.sel && !ui.q && (!centred || metres(centred, ui.me) > 50)) moveTo(first && !last ? 0 : 600);
  if (first) tick();
}
function locate(asked, maximumAge = 300000) {
  if (!canLocate) { if (asked) toast('网页要用 https 打开，手机才允许定位'); return; }
  if (asked) {
    follow = true;
    if (ui.me) return moveTo();
    toast('正在定位…');
  }
  const fail = (err) => { if (asked && !ui.me) toast(err.code === 1 ? '没有定位权限，可以在手机设置里打开' : '暂时定位不到，稍后再试'); };
  // 先要一个粗略但快的位置，再持续跟踪精确位置
  navigator.geolocation.getCurrentPosition(onFix, fail, { maximumAge, timeout: 8000 });
  if (!watching) { watching = true; navigator.geolocation.watchPosition(onFix, () => { watching = false; }, { enableHighAccuracy: true, maximumAge: 5000 }); }
}
$('locate').addEventListener('click', () => locate(true));
map.on('dragstart', () => { follow = false; });
map.on('zoomstart', (e) => { if (e.originalEvent) follow = false; });

let left = 0;
document.addEventListener('visibilitychange', () => {
  if (document.hidden) { left = Date.now(); return; }
  tick();
  if (left && Date.now() - left > 300000 && !ui.sel && !ui.q) { // 离开超过 5 分钟，算重新打开，回到自己的位置
    snap('peek');
    follow = true;
    if (ui.me) moveTo();
    locate(false, 0);
  }
});

let hush;
function toast(text) {
  $('toast').textContent = text;
  $('toast').classList.add('show');
  clearTimeout(hush);
  hush = setTimeout(() => $('toast').classList.remove('show'), 2400);
}

addEventListener('resize', () => snap(ui.snap));
function tick() { // 营业状态和距离会随时间变
  const top = $('body').scrollTop;
  if (ui.sel) renderDetail(byId[ui.sel], top); else renderList(top);
  if (ui.openNow) refreshMap();
}
setInterval(tick, 60000);
route();
locate(false);

if (PUBLISHED && 'serviceWorker' in navigator) {
  // 有新版本时：刚打开或刚切回来就直接换上，正在用就等下次
  let known = !!navigator.serviceWorker.controller;
  let fresh = false;
  let since = 0;
  const swap = () => {
    if (!fresh || ui.sel || ui.q || performance.now() - since > 20000) return;
    try {
      if (Date.now() - (sessionStorage.getItem('swap') ?? 0) < 300000) return; // 防止反复刷新
      sessionStorage.setItem('swap', Date.now());
    } catch { return; }
    location.reload();
  };
  const worker = navigator.serviceWorker.register('sw.js');
  worker.catch(() => {});
  navigator.serviceWorker.addEventListener('controllerchange', () => { if (known) { fresh = true; swap(); } known = true; });
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) return;
    since = performance.now();
    worker.then((w) => w.update()).catch(() => {});
    swap();
  });
}
window.started = true;
