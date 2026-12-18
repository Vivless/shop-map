import { createMap } from './map.js';
import { createPins } from './pins.js';
import { status } from './hours.js';
import { toGcj, metres } from './geo.js';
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

const { shops, amapKey, amapCode } = await load();
const byId = Object.fromEntries(shops.map((s) => [s.id, s]));
const placed = shops.filter((s) => s.loc);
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
  const mid = (k) => list.map((s) => s.loc[k]).sort((a, b) => a - b);
  const [x, y] = [mid(0), mid(1)];
  const cut = list.length > 20 ? 0.12 : 0; // 店多的城市去掉最偏的一成，开场不至于缩得太小
  const pick = (v, f) => v[Math.round((v.length - 1) * f)];
  return [[pick(x, cut), pick(y, cut)], [pick(x, 1 - cut), pick(y, 1 - cut)]];
};
const last = store.read('last', null); // 上次定位到的地方，开场先用它，等新位置来了再校正
const middle = (k) => placed.map((s) => s.loc[k]).sort((a, b) => a - b)[placed.length >> 1];

const pins = createPins(CATS);
let onMap = placed; // 筛选、搜索后留在地图上的店
const spots = () => onMap.map((s) => ({
  id: s.id, name: s.name.replace(/\s*[（(][^（(]*店[)）]$/, ''), cat: s.cat, near: !!s.near, dim: been.has(s.id) || !!s.shut, ...map.project(s.loc),
}));
let map = null;
let flash = null; // 刚点过、正在打开高德的那家，标记放大一下
map = createMap($('map'), {
  key: amapKey, code: amapCode,
  center: last ? toGcj(last) : [middle(0), middle(1)], zoom: last ? 15.8 : 14.8, // 从没定位过就先看收藏的中间地带
  paint(g, w, h) { if (map) pins.paint(g, w, h, map.zoom(), spots(), ui.sel ?? flash, ui.me && map.project(ui.me)); },
  moved() { if (map) settled(); },
  touched() { follow = false; },
  tapped(x, y) { // 点店铺直接打开高德 App；点空白处收起
    $('cities').hidden = true;
    $('q').blur();
    const id = pins.hit(x, y, spots());
    if (id) navigate(byId[id]);
    else if (ui.sel) go('');
    else if (ui.snap !== 'peek') snap('peek');
  },
  held(x, y) { // 长按店铺看详情
    const id = pins.hit(x, y, spots());
    if (id) go(id);
  },
});
map.redraw();
map.ready.catch(() => toast('底图没加载出来，店铺列表还能用'));

function settled() { // 镜头停下：更新列表，左上角的城市跟着地图走
  if (!ui.sel && !ui.q) renderList();
  const c = map.center();
  const near = placed.reduce((a, b) => (metres(c, b.loc) < metres(c, a.loc) ? b : a));
  ui.city = metres(c, near.loc) < 60000 ? near.city : null;
  $('cityName').textContent = ui.city ?? '选城市';
}

/* ---------- 列表 ---------- */
const origin = () => ui.me ?? map.center();
let from = null; // 搜索期间固定用开始搜索时的位置排序，看完一家回来顺序不变
const passes = (s) => (!ui.cat || s.cat === ui.cat) && (!ui.openNow || (!s.shut && status(s.hours)?.open));

function matches(filtered = true) {
  const words = ui.q.toLowerCase().split(/\s+/).filter(Boolean);
  const here = ui.q ? from : origin();
  const list = shops.filter((s) => (!filtered || passes(s)) && words.every((w) => s.text.includes(w)));
  const rank = (s) => (words.length && (s.name + (s.alias ?? '')).toLowerCase().includes(words[0]) ? 0 : 1);
  return list.map((s) => ({ s, d: s.loc ? metres(here, s.loc) : Infinity }))
    .sort((a, b) => rank(a.s) - rank(b.s) || a.d - b.d || 0);
}

function inView(at) {
  const p = map.project(at);
  return p.x > 0 && p.x < innerWidth && p.y > $('top').getBoundingClientRect().bottom && p.y < innerHeight - heights().peek;
}

const km = (d) => (d < 950 ? `${Math.max(10, Math.round(d / 10) * 10)} 米` : `${(d / 1000).toFixed(d < 9950 ? 1 : 0)} 公里`);

function state(s) {
  if (s.shut) return { cls: 'is-shut', text: s.shut, more: '' };
  if (!s.loc) return { cls: '', text: '还没定位', more: '' };
  const now = status(s.hours);
  if (!now) return null;
  return { cls: now.soon ? 'is-soon' : now.open ? 'is-open' : '', text: now.text, more: now.more };
}

function row({ s, d }) {
  const st = state(s);
  const place = s.near ? `在${s.near}` : s.addr;
  const line = [st && `<span class="${st.cls}">${esc(st.text)}</span>`, st?.more && esc(st.more), place && esc(place)].filter(Boolean).join(' · ');
  return `<div class="item${been.has(s.id) ? ' done' : ''}"><button type="button" class="row" ${s.loc ? 'data-go' : 'data-id'}="${esc(s.id)}">
    <span class="ico${s.loc ? (s.near ? ' near' : '') : ' none'}" style="--c:${CATS[s.cat].color}">${icon(s.cat)}</span>
    <span class="t"><strong>${esc(s.name)}</strong><small>${line || esc(s.cat)}</small></span>
    ${ui.me && s.loc ? `<span class="d">${km(d)}</span>` : ''}</button>${s.loc ? `<button type="button" class="more" data-id="${esc(s.id)}" aria-label="${esc(s.name)}的详情"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="m9 6 6 6-6 6"/></svg></button>` : ''}</div>`;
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
    list = all.filter((m) => m.s.loc && inView(m.s.loc));
    title = list.length ? `这一带 <b>${list.length}</b> 家` : '这一带没有收藏';
  }
  const head = `<h1>${title}</h1>${list.some((m) => m.s.loc) ? '<span>点店铺直接导航</span>' : ''}`;
  let html = list.map(row).join('');
  if (!list.length) {
    const next = !ui.q && all.find((m) => m.s.loc);
    const hidden = ui.q && (ui.cat || ui.openNow) ? matches(false).length : 0;
    html = `<div class="empty">${next ? `最近的是<button type="button" class="link" data-id="${esc(next.s.id)}">${esc(next.s.name)}</button>${ui.me ? km(next.d) : ''}`
      : hidden ? `按现在的筛选没有，全部店里有 ${hidden} 家。<button type="button" class="link" data-all>去掉筛选</button>`
      : ui.q ? '换个词试试，比如“咖啡”“粉汤”。' : '把上面的筛选去掉再看看。'}</div>`;
  }
  draw(head, html, top);
}

/* ---------- 详情 ---------- */
const ua = navigator.userAgent;
const iphone = /iPhone|iPad|iPod/.test(ua) || (/Mac/.test(ua) && navigator.maxTouchPoints > 1);
const android = /Android/i.test(ua);
const walking = (s) => ui.me && metres(ui.me, s.loc) <= 1500;

// 高德 App 的路线页：1.5 公里内按步行，其余按驾车，进了高德还能改
function routeUrl(s) {
  const [lng, lat] = s.loc;
  const q = [['sourceApplication', '小店地图'], ...(s.poi && !s.near ? [['did', s.poi]] : []), ['dlat', lat], ['dlon', lng], ['dname', s.name], ['dev', 0], ['t', walking(s) ? 2 : 0]]
    .map(([k, v]) => `${k}=${encodeURIComponent(v)}`).join('&');
  if (iphone) return `iosamap://path?${q}`;
  if (android) return `amapuri://route/plan/?${q}`;
  return `https://uri.amap.com/navigation?to=${s.loc.join(',')},${encodeURIComponent(s.name)}&mode=${walking(s) ? 'walk' : 'car'}&coordinate=gaode&callnative=1`;
}
let flashing;
function navigate(s) {
  if (!s.loc) return go(s.id);
  const url = routeUrl(s);
  document.documentElement.dataset.opened = url; // 便于检查跳到了哪
  flash = s.id; map.redraw();
  clearTimeout(flashing);
  flashing = setTimeout(() => { flash = null; map.redraw(); }, 1500);
  if (!iphone && !android) { open(url, '_blank', 'noopener'); return; }
  location.href = url;
  if (!store.read('hinted', false)) { store.write('hinted', true); toast('想看店铺详情：长按地图上的店，或点列表右边的箭头'); } else toast('正在打开高德地图…');
  setTimeout(() => { if (!document.hidden) toast('没跳到高德的话，看看手机有没有装高德地图'); }, 3000);
}

function renderDetail(s, top = 0) {
  const st = state(s);
  const d = ui.me && s.loc ? km(metres(ui.me, s.loc)) : '';
  const facts = [st && `<b class="${st.cls}">${esc(st.text)}</b>`, st?.more && esc(st.more), d && `离我 ${d}`].filter(Boolean).join(' · ');
  const about = [esc(s.cat), s.cost && `人均 ${s.cost} 元`, s.rating && `高德 ${s.rating} 分`].filter(Boolean).join(' · ');
  const notes = [
    s.near && `高德上没有这家店，标记定在${s.near}，到了附近再找一下。`,
    !s.loc && '这家还没查到位置，所以地图上没有。',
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
    <div class="acts">${s.loc ? `<button type="button" class="go" data-go="${esc(s.id)}"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M20 4 3.500 10.800l7 2.700 2.700 7z"/></svg>${walking(s) ? '走路过去' : '导航'}</button>`
      : `<a class="go" href="https://uri.amap.com/search?keyword=${encodeURIComponent(s.name)}&city=${encodeURIComponent(s.city)}&callnative=1" target="_blank" rel="noopener">在高德里搜</a>`}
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
function route() {
  const s = byId[decodeURIComponent(location.hash.slice(1))];
  const was = ui.sel;
  ui.sel = s?.id ?? null;
  $('cities').hidden = true;
  if (s) {
    if (!was) { ui.back = ui.snap; ui.top = $('body').scrollTop; } // 关掉详情后，列表回到打开前的高度和位置
    follow = false;
    $('q').blur(); renderDetail(s); snap('detail');
  } else { renderList(was && ui.q ? ui.top : 0); snap(was ? ui.back : ui.snap); }
  if (s?.loc) map.ease(s.loc, Math.max(map.zoom(), 16.5), [0, ($('top').offsetHeight - shown) / 2 + 8], 450);
  else map.redraw();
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
  const target = e.target.closest('[data-go]')?.dataset.go;
  if (target) return navigate(byId[target]);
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
function refreshMap() {
  onMap = (ui.q ? matches().map((m) => m.s) : shops.filter(passes)).filter((s) => s.loc);
  map.redraw();
}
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

const fit = (list) => list.length && map.fit(...area(list), { top: 120, bottom: Math.min(shown, innerHeight * 0.45) + 24, left: 40, right: 40 }, 16.5);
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
  typing = setTimeout(() => { if (ui.q) fit(matches().map((m) => m.s).filter((s) => s.loc)); }, 400);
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
/* ---------- 定位：一打开就到我自己的位置，没动过地图就一直跟着我 ---------- */
let centred = null; // 上次把地图移到了哪
let watching = false;
const canLocate = isSecureContext && 'geolocation' in navigator;

function moveTo(duration = 600) {
  centred = ui.me;
  map.ease(ui.me, Math.max(map.zoom(), 16), [0, ($('top').offsetHeight - Math.min(shown, innerHeight * 0.6)) / 2], duration);
}
function onFix({ coords }) {
  const first = !ui.me;
  const raw = [coords.longitude, coords.latitude];
  store.write('last', raw);
  ui.me = toGcj(raw);
  $('locate').classList.add('on');
  map.redraw();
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
