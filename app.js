import { createMap } from './map.js';
import { createPins } from './pins.js';
import { status } from './hours.js';
import { toGcj, metres } from './geo.js';
import { load, PUBLISHED } from './data.js';

const $ = (id) => document.getElementById(id);
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

const CATS = {
  吃饭: { path: 'M4 3v5a3 3 0 0 0 6 0V3M7 3v18M19 21V3c-3 2-4 5-4 9l4 2' },
  粉面小吃: { path: 'M3 11h18a9 9 0 0 1-18 0zM9 4l3 7m3-9-3 9' },
  咖啡甜品: { path: 'M3 9h14v3a7 7 0 0 1-14 0zM17 9h1a3 3 0 0 1 0 6h-1M8 3v2.5M12 3v2.5' },
  喝酒: { path: 'M4 4h16l-8 9zM12 13v7M8 20h8' },
};
const icon = (cat) => `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="${CATS[cat].path}"/></svg>`;

const { shops, amapKey, amapCode } = await load();
const byId = Object.fromEntries(shops.map((s) => [s.id, s]));
const placed = shops.filter((s) => s.loc);
for (const s of shops) {
  s.text = [s.name, s.alias, s.city, s.cat, s.addr, s.tip, ...(s.dishes ?? [])].filter(Boolean).join(' ').toLowerCase();
}

// 分店组以 branchOf 指向的本店为组名，组内保留本店和全部分店。
const groupByKey = new Map();
for (const shop of shops) {
  const key = shop.branchOf || shop.id;
  if (!groupByKey.has(key)) groupByKey.set(key, { key, members: [] });
  groupByKey.get(key).members.push(shop);
}
const groupOf = (shop) => groupByKey.get(shop.branchOf || shop.id);
const shortName = (name) => name.replace(/\s*[（(][^）)]*[)）]$/, '').trim() || name;
const branchName = (name) => name.match(/[（(]([^）)]+店)[)）]$/)?.[1] || name;

const store = {
  read: (key, empty) => { try { return JSON.parse(localStorage.getItem(key)) ?? empty; } catch { return empty; } },
  write: (key, value) => { try { localStorage.setItem(key, JSON.stringify(value)); return true; } catch { return false; } },
};
const been = new Set(store.read('been', []));
const ui = {
  cat: null, openNow: false, q: '', me: null, sel: null, snap: 'half',
  city: '海口', searchCity: '', expanded: new Set(), sourcesOpen: false,
};
/* ---------- 地图 ---------- */
const area = (list) => {
  const mid = (k) => list.map((s) => s.loc[k]).sort((a, b) => a - b);
  const [x, y] = [mid(0), mid(1)];
  const cut = !ui.q && list.length > 20 ? 0.12 : 0; // 切换城市时略去离群点，搜索时保留全部匹配店铺。
  const pick = (v, f) => v[Math.round((v.length - 1) * f)];
  return [[pick(x, cut), pick(y, cut)], [pick(x, 1 - cut), pick(y, 1 - cut)]];
};
const last = store.read('last', null); // 上次定位到的地方，开场先用它，等新位置来了再校正
const middle = (k) => placed.map((s) => s.loc[k]).sort((a, b) => a - b)[placed.length >> 1];

const pins = createPins(CATS);
let onMap = [];
let visiblePins = [];
function spots(project, w, h) {
  // 用这一帧画布已有的尺寸，避免在底图改动后逐个读窗口布局。
  const visible = [];
  for (const s of onMap) {
    const { x, y } = project(s.loc);
    if (x <= -32 || x >= w + 32 || y <= -32 || y >= h + 32) continue;
    const visited = been.has(s.id);
    visible.push({
      x, y, id: s.id, cat: s.cat, name: shortName(s.name), count: s.branchCount ?? 1,
      been: visited, dim: visited || !!s.shut,
    });
  }
  return visible;
}
let map = null;
let pressedPin = null;
let flash = null; // 刚点过、正在打开高德的那家，标记放大一下
const pinPicker = $('pinPicker');
function hidePinPicker() {
  if (!pinPicker) return;
  pinPicker.hidden = true;
  pinPicker.replaceChildren();
}
function showPinPicker(ids) {
  if (!pinPicker || !ids?.length) return;
  pressedPin = null;
  pinPicker.innerHTML = ids.map((id) => {
    const s = byId[id];
    return `<button type="button" data-id="${esc(id)}"><strong>${esc(s.name)}</strong><small>${esc(s.city)} · ${esc(s.addr || '地址待确认')}</small></button>`;
  }).join('');
  pinPicker.hidden = false;
  const first = byId[ids[0]];
  if (first?.loc) {
    const point = map.project(first.loc);
    const edge = 12;
    const gap = 8;
    const topBar = $('top');
    const safeTop = Math.max(edge, topBar.hidden ? edge : topBar.getBoundingClientRect().bottom + gap);
    const sheetTop = $('sheet').getBoundingClientRect().top;
    const safeBottom = Math.max(safeTop + 44, sheetTop - edge);
    pinPicker.style.transform = 'none';
    pinPicker.style.left = '0px';
    pinPicker.style.top = '0px';
    pinPicker.style.maxHeight = `${Math.max(44, Math.min(360, safeBottom - safeTop))}px`;
    const width = pinPicker.offsetWidth;
    const height = pinPicker.offsetHeight;
    const left = Math.min(Math.max(edge, point.x - width / 2), innerWidth - edge - width);
    const above = point.y - gap - height;
    const below = point.y + gap;
    const top = above >= safeTop ? above : below + height <= safeBottom ? below : Math.max(safeTop, safeBottom - height);
    pinPicker.style.left = `${left}px`;
    pinPicker.style.top = `${top}px`;
  }
  map.redraw();
}
map = createMap($('map'), {
  key: amapKey, code: amapCode,
  center: last ? toGcj(last) : [middle(0), middle(1)], zoom: last ? 15.8 : 14.8, // 从没定位过就先看收藏的中间地带
  paint(g, w, h, frame) {
    if (!map) return;
    visiblePins = spots(frame.project, w, h);
    pins.paint(g, w, h, frame.zoom, visiblePins, pressedPin ?? ui.sel ?? flash, ui.me && frame.project(ui.me));
  },
  moved() { if (map) settledSoon(); },
  touched() { follow = false; hidePinPicker(); },
  pressed(x, y) {
    const id = pins.hit(x, y, visiblePins);
    const first = Array.isArray(id) ? id[0] : id;
    if (first && first !== ui.sel) {
      pressedPin = first;
      map.redraw();
    }
    return id;
  },
  cancelled() {
    if (!pressedPin) return;
    pressedPin = null;
    map.redraw();
  },
  tapped(id) { // 点店铺进入当前页详情；点空白处收起
    setCitiesOpen(false);
    $('q').blur();
    if (Array.isArray(id)) return showPinPicker(id);
    hidePinPicker();
    if (id) go(id);
    else if (ui.sel) go('');
    else if (ui.snap !== 'peek') snap('peek');
  },
  held(id) { // 长按店铺看详情
    if (Array.isArray(id)) return showPinPicker(id);
    hidePinPicker();
    if (id) go(id);
  },
});
map.redraw();
map.ready.catch(() => {
  if (!ui.sel && !ui.q && ui.snap !== 'full') toast('底图没加载出来，店铺列表还能用', true);
});

let settleTimer;
function settledSoon() {
  clearTimeout(settleTimer);
  settleTimer = setTimeout(() => { settleTimer = null; settled(); }, 80);
}
function settled() {
  if (ui.sel) return;
  if (!ui.q) {
    const c = map.center();
    const near = placed.reduce((a, b) => metres(c, b.loc) < metres(c, a.loc) ? b : a);
    ui.city = metres(c, near.loc) < 60000 ? near.city : null;
    $('cityName').textContent = ui.city ?? '选城市';
  }
  renderList($('body').scrollTop);
}

/* ---------- 列表 ---------- */
const origin = () => ui.me ?? map.center();
const distance = (s, here) => s.loc ? metres(here, s.loc) : Infinity;
let searchOrigin = null;
let beforeSearch = null;
const passes = (s) => {
  if (ui.cat && s.cat !== ui.cat) return false;
  if (!ui.openNow) return true;
  const now = status(s.hours);
  return !s.shut && now && now.open !== false;
};

// 先在同一门店上匹配所有关键词，品牌名命中时同时给出该品牌的其他分店。
function matches(filtered = true) {
  const here = ui.me ?? searchOrigin ?? map.center();
  const unplaced = ui.q === '还没定位';
  const words = unplaced ? [] : ui.q.toLowerCase().split(/\s+/).filter(Boolean);
  const result = [];
  for (const group of groupByKey.values()) {
    const eligible = group.members.filter((s) => (!unplaced || !s.loc) && (!filtered || passes(s)));
    const hits = eligible.filter((s) => words.every((word) => s.text.includes(word)));
    if (!hits.length) continue;
    const root = byId[group.key] ?? group.members[0];
    const containsWords = (text) => words.every((word) => text.toLowerCase().includes(word));
    const nameHit = hits.some((s) => containsWords([s.name, s.alias].join(' ')));
    // 只命中分店名里的地名时，保留对应门店，例如搜“定安”。
    const brandHit = containsWords([shortName(root.name), root.alias].join(' '));
    const members = brandHit ? eligible : hits;
    members.sort((a, b) => distance(a, here) - distance(b, here));
    result.push({ group, members, nameHit });
  }
  return result;
}

function forCity(all) {
  const here = ui.me ?? searchOrigin ?? map.center();
  const results = [];
  for (const match of all) {
    const members = ui.searchCity ? match.members.filter((s) => s.city === ui.searchCity) : match.members;
    if (!members.length) continue;
    results.push({ ...match, members, s: members[0], d: distance(members[0], here) });
  }
  return results.sort((a, b) => b.nameHit - a.nameHit || a.d - b.d);
}

const km = (d) => d < 1000 ? `${Math.max(10, Math.round(d / 10) * 10)} m` : `${(d / 1000).toFixed(d < 9950 ? 1 : 0)} km`;
function state(s) {
  if (s.shut) return { cls: 'is-shut', text: s.shut, more: '' };
  if (!s.loc) return { cls: '', text: '还没定位', more: '' };
  const now = status(s.hours);
  if (!now) return null;
  return { cls: now.open === true ? 'is-open' : now.open === false ? 'is-shut' : '', text: now.text, more: now.more };
}

function dishes(s) {
  // 括号里的配料仍属于同一份招牌。
  return (s.dishes ?? []).flatMap((dish) => dish.split(/[、,，](?![^（(）)]*[）)])/))
    .map((dish) => dish.trim()).filter(Boolean);
}
function dishTag(dish) {
  return `<span class="tag">${esc(dish)}</span>`;
}
const visitedTag = (s) => been.has(s.id) ? '<span class="tag been-tag">✓ 去过</span>' : '';
const about = (s) => [s.cat, s.cost && `人均 ${s.cost} 元`, s.rating && `高德 ${s.rating}`].filter(Boolean).map(esc).join(' · ');
function hoursLine(s) {
  const st = state(s);
  if (!st) return '';
  return [`<span class="${st.cls}">${esc(st.text)}</span>`, st.more && esc(st.more)].filter(Boolean).join(' · ');
}
function row({ s, d, members, group }) {
  const chain = members.length > 1;
  const expanded = ui.expanded.has(group.key);
  const action = chain ? `data-expand="${esc(group.key)}" aria-expanded="${expanded}"` : `data-go="${esc(s.id)}"`;
  const count = chain ? `<span class="tag count">${expanded ? '收起分店' : `共 ${members.length} 家店`}</span>` : '';
  const tags = visitedTag(s) + count + dishes(s).slice(0, chain ? 1 : 2).map(dishTag).join('');
  const info = hoursLine(s) || esc(s.near || s.addr || '');
  return `<div class="item">
    <button type="button" class="row" ${action}>
      <span class="ico">${icon(s.cat)}</span>
      <span class="t"><strong>${esc(s.name)}</strong><small>${about(s)}</small>
        ${info ? `<small>${info}</small>` : ''}
        ${tags ? `<span class="tags">${tags}</span>` : ''}
      </span>
    </button>
    <button type="button" class="more" data-id="${esc(s.id)}" aria-label="${esc(s.name)}的详情">
      ${ui.me ? km(d) : ''}<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m9 6 6 6-6 6"/></svg>
    </button>
    ${expanded && chain ? `<div class="sublist">${members.map(branchRow).join('')}</div>` : ''}
  </div>`;
}

let drawn = ''; // 内容没变就不重画，免得打断正在进行的滑动
let appendFrame = 0;
function draw(head, body, top, searchRows) {
  if (head + body === drawn) return;
  cancelAnimationFrame(appendFrame);
  drawn = head + body;
  $('head').innerHTML = head;
  const panel = $('body');
  // 仅逐字输入时分批插入结果。返回详情前的列表时，一次铺好所有行再恢复滚动位置。
  const batch = 24;
  if (searchRows?.length > batch) {
    panel.innerHTML = searchRows.slice(0, batch).join('');
    let start = batch;
    function appendRows() {
      panel.insertAdjacentHTML('beforeend', searchRows.slice(start, start + batch).join(''));
      start += batch;
      if (start < searchRows.length) appendFrame = requestAnimationFrame(appendRows);
    }
    appendFrame = requestAnimationFrame(appendRows);
  } else {
    panel.innerHTML = body;
  }
  panel.scrollTop = top;
}

function branchRow(s) {
  const right = s.loc ? (ui.me ? km(distance(s, ui.me)) : '') : '还没定位';
  return `<button type="button" class="branch-row" data-id="${esc(s.id)}" aria-label="${esc(s.name)}的详情">
    <span>${esc(branchName(s.name))} · ${esc(s.city)}</span>${visitedTag(s)}<small>${right}</small>
  </button>`;
}

function searchGroup({ s, d, members, group }) {
  const expanded = ui.expanded.has(group.key);
  const shown = expanded ? members : members.slice(0, 2);
  const title = members.length > 1 ? shortName((byId[group.key] ?? s).name) : s.name;
  const first = ui.me && s.loc ? `离我最近：${esc(branchName(s.name))} · ${km(d)}` : esc(s.addr || s.city);
  const st = state(s);
  const detail = st ? ` · <span class="${st.cls}">${esc(st.text)}</span>` : '';
  const toggle = members.length > 2 ? `<button type="button" class="expand-group" data-expand="${esc(group.key)}" aria-expanded="${expanded}">
    ${expanded ? '收起分店' : `查看全部 ${members.length} 家`}
  </button>` : '';
  return `<section class="result-group">
    <button type="button" class="group-head" data-id="${esc(s.id)}">
      <strong>${esc(title)}</strong><span class="tag branch">${members.length} 家店</span>
    </button>
    <p class="nearest">${first}${detail}</p>
    ${shown.map(branchRow).join('')}${toggle}
  </section>`;
}

function resultCities(all) {
  const members = all.flatMap((m) => m.members);
  const counts = new Map();
  for (const s of members) counts.set(s.city, (counts.get(s.city) || 0) + 1);
  const options = [['', members.length], ...counts];
  const box = $('resultCities');
  const html = options.map(([city, count]) =>
    `<button type="button" data-scope="${esc(city)}" aria-pressed="${ui.searchCity === city}">${esc(city || '全部')} ${count}</button>`
  ).join('');
  if (box.innerHTML !== html) box.innerHTML = html;
  $('cityName').textContent = ui.searchCity || '全部城市';
}

// 地图的叠放顺序固定，复用同一个中文数字排序器。
const compareId = new Intl.Collator('zh-Hans-CN', { numeric: true }).compare;
function renderList(top = 0, typingQuery = false) {
  const all = matches();
  const results = forCity(all);
  onMap = results.flatMap(({ members }) => members).filter((s) => s.loc)
    .sort((a, b) => compareId(a.id, b.id));
  map.redraw();
  const list = ui.q ? results : nearby(results);
  let title;
  if (ui.q) {
    resultCities(all);
    const count = list.reduce((n, m) => n + m.members.length, 0);
    title = list.length ? `${list.length} 个牌子 · ${count} 家店` : '没有找到';
  } else {
    title = list.length ? `附近 ${list.length} 家` : '这一带没有收藏';
  }
  let sort = ui.me ? '按距离排序' : '按地图中心排序';
  if (ui.q && list.some((m) => !m.nameHit) && list.some((m) => m.nameHit)) sort = '店名优先';
  const head = `<h1>${title}</h1>${list.some((m) => m.s.loc) ? `<span>${sort}</span>` : ''}`;
  const rows = list.map(ui.q ? searchGroup : row);
  let html = rows.join('');
  if (!list.length) {
    const next = !ui.q && results.find((m) => m.s.loc);
    const hidden = ui.q && (ui.cat || ui.openNow) ? forCity(matches(false)).length : 0;
    html = `<div class="empty">${next ? `最近的是<button type="button" class="link" data-id="${esc(next.s.id)}">${esc(next.s.name)}</button>${ui.me ? km(next.d) : ''}`
      : hidden ? `按现在的筛选没有，全部店里有 ${hidden} 个牌子。<button type="button" class="link" data-all>去掉筛选</button>`
      : ui.q ? '换个词试试，比如“咖啡”“粉汤”。' : '把上面的筛选去掉再看看。'}</div>`;
  }
  draw(head, html, top, typingQuery ? rows : null);
}

function nearby(results) {
  // 抽屉上拉时沿用收起时的视野，避免列表越拉越短。
  const top = $('top').getBoundingClientRect().bottom;
  const bottom = innerHeight - heights().peek;
  return results.filter(({ s }) => {
    if (!s.loc) return false;
    const p = map.project(s.loc);
    return p.x > 0 && p.x < innerWidth && p.y > top && p.y < bottom;
  });
}

/* ---------- 详情 ---------- */
const ua = navigator.userAgent;
const iphone = /iPhone|iPad|iPod/.test(ua) || (/Mac/.test(ua) && navigator.maxTouchPoints > 1);
const android = /Android/i.test(ua);
const walking = (s) => ui.me && metres(ui.me, s.loc) <= 1500;

// 高德 App 的路线页：1.5 公里内按步行，其余按驾车，进了高德还能改
function routeUrl(s) {
  const [lng, lat] = s.loc;
  const q = [['sourceApplication', '有个小店'], ...(s.poi && !s.near ? [['did', s.poi]] : []), ['dlat', lat], ['dlon', lng], ['dname', s.name], ['dev', 0], ['t', walking(s) ? 2 : 0]]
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
  if (!store.read('hinted', false)) store.write('hinted', true);
  toast('正在打开高德地图…');
  setTimeout(() => { if (!document.hidden) toast('没跳到高德的话，看看手机有没有装高德地图'); }, 3000);
}

function otherBranches(s) {
  const here = ui.me ?? s.loc ?? origin();
  const others = groupOf(s).members.filter((m) => m.id !== s.id);
  if (!others.length) return '';
  others.sort((a, b) => distance(a, here) - distance(b, here));
  const rows = others.map((m) => {
    const dist = m.loc ? km(distance(m, here)) : '还没定位';
    return `<button type="button" data-id="${esc(m.id)}">
      <span>${esc(m.name)}</span><small>${esc(m.addr || m.city)}</small><small>· ${dist} ›</small>
    </button>`;
  });
  return `<div class="sec branches"><h2>同一家的其他店</h2>${rows.join('')}</div>`;
}

function sources(s) {
  if (!s.src?.length) return '';
  const links = s.src.map((url, i) =>
    `<a href="${esc(url)}" target="_blank" rel="noopener">视频 ${i + 1}</a>`
  ).join('');
  return `<div class="sec sources"><h2>收藏来源</h2>
    <button type="button" class="source-toggle" aria-expanded="${ui.sourcesOpen}">
      抖音收藏「吃」· ${s.src.length} 条视频<span aria-hidden="true">›</span>
    </button>
    <div class="source-links" ${ui.sourcesOpen ? '' : 'hidden'}>${links}</div>
  </div>`;
}

function renderDetail(s, top = 0) {
  const d = ui.me && s.loc ? km(distance(s, ui.me)) : '';
  const facts = hoursLine(s);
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
  const tags = dishes(s).map(dishTag).join('');
  const head = `<h1 class="name">${esc(s.name)}</h1>`;
  const nav = s.loc ? `<button type="button" class="go" data-go="${esc(s.id)}">
    <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M20 4 3.5 10.8l7 2.7 2.7 7z"/></svg>导航${d ? ` · ${d}` : ''}
  </button>` : `<a class="go" href="https://uri.amap.com/search?keyword=${encodeURIComponent(s.name)}&city=${encodeURIComponent(s.city)}&callnative=1" target="_blank" rel="noopener">在高德里搜</a>`;
  draw(head, `<div class="detail">
    ${facts ? `<p class="meta">${facts}</p>` : ''}<p class="meta">${about(s)}</p>
    <div class="acts">
      ${nav}
      <button type="button" class="been" aria-pressed="${been.has(s.id)}">${been.has(s.id) ? '已去过' : '去过'}</button>
      ${s.addr ? `<button type="button" class="copy-action" aria-label="复制地址">
        <svg viewBox="0 0 24 24" aria-hidden="true"><rect x="8" y="8" width="12" height="12" rx="2.5"/><path d="M16 8V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h2"/></svg>
      </button>` : ''}
    </div>
    ${notes.length ? `<p class="note">${esc(notes.join(''))}</p>` : ''}
    ${tags ? `<div class="sec"><h2>招牌</h2><div class="dish-tags">${tags}</div></div>` : ''}
    ${sec('备注', tip && [tip])}
    ${s.addr ? `<div class="sec addr"><div><h2>地址</h2><p>${esc(s.addr)}</p></div><button type="button" id="copy">复制</button></div>` : ''}
    ${sec('停车', s.parking && [s.parking])}
    ${sec('营业时间', [...(s.hours?.split('；') ?? []), ...noted.map((t) => `你记的是 ${t}`)])}
    ${sources(s)}${otherBranches(s)}
  </div>`, top);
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
function frame() {
  return { center: map.center(), zoom: map.zoom(), snap: ui.snap, top: $('body').scrollTop };
}
let beforeDetail = null;
function focusDetail(s) {
  if (!s.loc) { map.redraw(); return; }
  const point = map.project(s.loc);
  const panelTop = innerHeight - heights().detail;
  const safeTop = panelTop - 52;
  if (point.x < 32 || point.x > innerWidth - 32 || point.y < 32 || point.y > safeTop) {
    const target = Math.max(56, safeTop);
    map.ease(s.loc, map.zoom(), [0, target - innerHeight / 2], 260);
  } else map.redraw();
}
function route() {
  pressedPin = null;
  hidePinPicker();
  let id = '';
  try {
    id = decodeURIComponent(location.hash.slice(1));
  } catch {
    history.replaceState(null, '', location.pathname);
    return route();
  }
  const s = byId[id];
  if (s && !ui.sel) beforeDetail = frame();
  ui.sel = s?.id ?? null;
  ui.sourcesOpen = false;
  $('top').hidden = !!s;
  $('close').hidden = !s;
  $('locate').hidden = !!s;
  sheet.classList.toggle('details', !!s);
  setCitiesOpen(false);
  if (s) {
    if (!onMap.some((p) => p.id === s.id)) onMap = onMap.length ? [...onMap, s] : placed.slice();
    map.redraw();
    follow = false;
    $('q').blur();
    renderDetail(s);
    snap('detail');
    focusDetail(s);
  } else {
    // 详情关闭后保持当前地图镜头，列表回到进入详情前的滚动位置。
    sheet.classList.add('restoring');
    snap(beforeDetail?.snap ?? 'peek');
    settled();
    $('body').scrollTop = beforeDetail?.top ?? 0;
    sheet.classList.remove('restoring');
    beforeDetail = null;
  }
}
addEventListener('hashchange', route);

/* ---------- 抽屉 ---------- */
const sheet = $('sheet');
let shown = 0;
function heights() {
  const top = parseFloat(getComputedStyle($('top')).top);
  const full = innerHeight - top - (ui.sel ? 48 : ui.q ? 106 : 54);
  const safe = parseFloat(getComputedStyle($('body')).paddingBottom) - 16;
  const half = Math.min(Math.round(innerHeight * 0.47), full - 28);
  return {
    peek: Math.min(118 + safe, half), half, full,
    detail: innerHeight - Math.min(214, Math.round(innerHeight * 0.32)),
  };
}
const locateButton = $('locate');
const hint = $('toast');
const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');
function place(h, full) {
  shown = h;
  const offset = `translateY(${-h}px)`;
  sheet.style.transform = offset;
  locateButton.style.transform = offset;
  locateButton.classList.toggle('away', h >= full - 10);
  hint.style.setProperty('--hint-y', `${-h}px`);
}
function fitSheet(h) {
  sheet.style.height = `${h}px`;
}
function snap(name, sizes = heights()) {
  ui.snap = name;
  sheet.dataset.snap = name;
  const results = !!ui.q && name === 'full' && !ui.sel;
  document.body.classList.toggle('results', results);
  $('resultCities').hidden = !results;
  $('chips').hidden = results;
  if ((ui.sel || ui.q || name === 'full') && $('toast').classList.contains('map-hint')) {
    $('toast').classList.remove('show');
  }
  const h = sizes[name];
  $('map').style.setProperty('--peek', `${sizes.peek}px`);
  // 上移前铺足内容，下移落定后再缩小滚动视口，避免底部出现白块或截断末行。
  if (h >= shown || sheet.classList.contains('restoring') || reducedMotion.matches) fitSheet(h);
  place(h, sizes.full);
}
sheet.addEventListener('transitionend', (e) => {
  if (e.target === sheet && e.propertyName === 'transform' && !drag) fitSheet(shown);
});

let drag = null;
let dragged = false;
function dragging(active) {
  sheet.classList.toggle('dragging', active);
  locateButton.classList.toggle('dragging', active);
  hint.classList.toggle('dragging', active);
}
sheet.addEventListener('click', (e) => { if (dragged) e.stopPropagation(); }, true);
sheet.addEventListener('pointerdown', (e) => {
  if (drag || e.button || (ui.snap !== 'peek' && !e.target.closest('#grip'))) return;
  const sizes = heights();
  const h = innerHeight - sheet.getBoundingClientRect().top;
  const paused = Math.abs(shown - h) > .5;
  drag = { y: e.clientY, h, t: e.timeStamp, sizes, paused, moved: false, id: e.pointerId, frame: 0 };
  if (paused) {
    dragging(true);
    place(h, sizes.full);
  }
}, { passive: true });
addEventListener('pointermove', (e) => {
  if (!drag || e.pointerId !== drag.id) return;
  const dy = drag.y - e.clientY;
  if (!drag.moved && Math.abs(dy) < 6) return;
  if (!drag.moved) {
    drag.moved = true;
    dragging(true);
  }
  drag.next = Math.max(80, Math.min(drag.sizes.full, drag.h + dy));
  // 下拉时保留当前滚动视口，避免靠近列表末尾时被浏览器向前挤一截。
  if (drag.next > drag.h && !drag.extended) {
    fitSheet(drag.sizes.full);
    drag.extended = true;
  }
  if (!drag.frame) drag.frame = requestAnimationFrame(() => {
    drag.frame = 0;
    place(drag.next, drag.sizes.full);
  });
}, { passive: true });
const drop = (e) => {
  if (!drag || e.pointerId !== drag.id) return;
  const { moved, paused, y, t, next, frame, sizes } = drag;
  cancelAnimationFrame(frame);
  drag = null;
  if (!moved && !paused) return;
  dragging(false);
  if (!moved || e.type === 'pointercancel') return snap(ui.snap);
  dragged = true; // 松手后浏览器还会补一个 click，别当成点了店铺
  setTimeout(() => { dragged = false; }, 50);
  const speed = (y - e.clientY) / Math.max(1, e.timeStamp - t); // 像素/毫秒，向上为正
  const stops = ui.sel ? ['detail', 'full'] : ['peek', 'half', 'full'];
  const aim = next + speed * 160;
  if (ui.sel && aim < sizes.peek + 40) return go('');
  const nearest = stops.reduce((a, b) => Math.abs(sizes[b] - aim) < Math.abs(sizes[a] - aim) ? b : a);
  snap(nearest, sizes);
};
addEventListener('pointerup', drop, { passive: true });
addEventListener('pointercancel', drop, { passive: true });
$('grip').addEventListener('click', () => { if (!ui.sel) snap(ui.snap === 'peek' ? 'half' : 'peek'); });

$('body').addEventListener('click', async (e) => {
  const exp = e.target.closest('[data-expand]')?.dataset.expand;
  if (exp) {
    const item = e.target.closest('.item');
    const top = item ? item.offsetTop - $('body').offsetTop : $('body').scrollTop;
    if (ui.expanded.has(exp)) ui.expanded.delete(exp);
    else ui.expanded.add(exp);
    if (ui.snap === 'peek') snap('half');
    renderList(top);
    return;
  }
  const target = e.target.closest('[data-go]')?.dataset.go;
  if (target) return navigate(byId[target]);
  const id = e.target.closest('[data-id]')?.dataset.id;
  if (id) return go(id);
  if (e.target.closest('[data-all]')) { ui.cat = null; ui.openNow = false; return filter(); }
  const button = e.target.closest('.been');
  if (button) {
    been[been.has(ui.sel) ? 'delete' : 'add'](ui.sel);
    if (!store.write('been', [...been])) toast('浏览器不让保存，关掉页面后“去过”会丢失');
    button.setAttribute('aria-pressed', been.has(ui.sel));
    button.textContent = been.has(ui.sel) ? '已去过' : '去过';
    map.redraw();
  }
  if (e.target.closest('.source-toggle')) {
    ui.sourcesOpen = !ui.sourcesOpen;
    $('body').querySelector('.source-toggle').setAttribute('aria-expanded', String(ui.sourcesOpen));
    const links = $('body').querySelector('.source-links');
    links.hidden = !ui.sourcesOpen;
    if (ui.sourcesOpen) links.scrollIntoView({ block: 'nearest' });
    return;
  }
  if (e.target.closest('#copy, .copy-action')) {
    const s = byId[ui.sel];
    try { await navigator.clipboard.writeText(`${s.name} ${s.addr}`); toast('地址已复制'); } catch { toast('复制不了，长按地址可以选中'); }
  }
});
$('close').addEventListener('click', () => go(''));
pinPicker?.addEventListener('click', (e) => {
  const id = e.target.closest('[data-id]')?.dataset.id;
  if (!id) return;
  hidePinPicker();
  go(id);
});
document.addEventListener('pointerdown', (e) => {
  if (pinPicker && !pinPicker.hidden && !e.target.closest('#pinPicker')) hidePinPicker();
});

/* ---------- 搜索、筛选、城市 ---------- */
$('chips').innerHTML = `<button type="button" data-open aria-pressed="false">营业中</button>${
  Object.keys(CATS).map((c) => `<button type="button" data-cat="${c}" aria-pressed="false">${icon(c)}${c}</button>`).join('')}`;
$('chips').addEventListener('click', (e) => {
  const b = e.target.closest('button');
  if (!b) return;
  if ('open' in b.dataset) ui.openNow = !ui.openNow; else ui.cat = ui.cat === b.dataset.cat ? null : b.dataset.cat;
  filter();
});
function filter() {
  for (const c of $('chips').children) c.setAttribute('aria-pressed', 'open' in c.dataset ? ui.openNow : c.dataset.cat === ui.cat);
  renderList();
}

function fit(list) {
  if (!list.length) return;
  const pad = { top: 130, bottom: Math.min(shown, heights().half) + 24, left: 40, right: 40 };
  map.fit(...area(list), pad, 16.5);
}

let typing;
function search(city = '') {
  const had = ui.q;
  ui.q = $('q').value.trim();
  ui.searchCity = city;
  ui.expanded.clear();
  if (!had && ui.q) {
    searchOrigin = origin();
    beforeSearch = frame();
  }
  follow = false;
  $('clear').hidden = !$('q').value;
  $('searchBtn').hidden = !$('clear').hidden;
  clearTimeout(typing);
  if (ui.q) {
    snap('full');
    renderList(0, true);
    $('body').scrollTop = 0;
    typing = setTimeout(() => { if (!ui.sel) fit(onMap); }, 400);
  } else if (had) {
    searchOrigin = null;
    snap(beforeSearch?.snap === 'full' ? 'half' : beforeSearch?.snap ?? 'half');
    if (beforeSearch) map.ease(beforeSearch.center, beforeSearch.zoom, [0, 0], 0);
    beforeSearch = null;
    settled();
  }
}
$('q').addEventListener('input', () => search());
$('q').addEventListener('keydown', (e) => {
  if (e.key === 'Enter') {
    $('q').blur();
    snap('half');
    clearTimeout(typing);
    if (ui.q) fit(onMap);
  }
});
$('q').addEventListener('focus', () => { setCitiesOpen(false); if (ui.q) snap('full'); });
$('clear').addEventListener('click', () => { $('q').value = ''; search(); });
$('searchBtn').addEventListener('click', () => $('q').focus());

function chooseScope(city) {
  ui.searchCity = city;
  ui.expanded.clear();
  snap('full');
  renderList();
  $('body').scrollTop = 0;
  clearTimeout(typing);
  fit(onMap);
}
$('resultCities').addEventListener('click', (e) => {
  const button = e.target.closest('button');
  if (button) chooseScope(button.dataset.scope);
});

const cities = [...new Set(shops.map((s) => s.city))]
  .map((city) => ({ city, count: placed.filter((s) => s.city === city).length }))
  .sort((a, b) => b.count - a.count);
const unplacedCount = shops.length - placed.length;
function setCitiesOpen(open) {
  const box = $('cities');
  box.hidden = !open;
  $('city').setAttribute('aria-expanded', String(open));
  $('top').classList.toggle('choosing', open);
  if (!open) return;
  const buttons = ui.q
    ? [...$('resultCities').children].map((b) =>
      `<button type="button" data-scope="${esc(b.dataset.scope)}" aria-current="${b.dataset.scope === ui.searchCity}">${esc(b.dataset.scope || '全部城市')}</button>`)
    : cities.map(({ city, count }) =>
      `<button type="button" data-city="${esc(city)}" aria-current="${city === ui.city}" aria-label="${esc(city)}，${count} 家有位置的店">${esc(city)}<small>${count}</small></button>`);
  box.innerHTML = (ui.q ? '' : '<p>有位置的店（家）</p>') + buttons.join('') +
    (unplacedCount ? `<button type="button" data-unplaced>查看还没定位的 ${unplacedCount} 家</button>` : '');
}
$('city').addEventListener('click', () => setCitiesOpen($('cities').hidden));
document.addEventListener('pointerdown', (e) => {
  if (!$('cities').hidden && !e.target.closest('#cities, #city')) setCitiesOpen(false);
});
$('cities').addEventListener('click', (e) => {
  const button = e.target.closest('button');
  if (!button) return;
  setCitiesOpen(false);
  if ('scope' in button.dataset) return chooseScope(button.dataset.scope);
  if ('unplaced' in button.dataset) {
    $('q').value = '还没定位';
    return search();
  }
  const city = button.dataset.city;
  const located = placed.filter((s) => s.city === city);
  if (!located.length) {
    $('q').value = city;
    return search(city);
  }
  ui.city = city;
  $('cityName').textContent = city;
  ui.expanded.clear();
  follow = false;
  snap('peek');
  fit(located);
});
/* ---------- 定位：一打开就到我自己的位置，没动过地图就一直跟着我 ---------- */
let centred = null; // 上次把地图移到了哪
let watching = false;
const canLocate = isSecureContext && 'geolocation' in navigator;

function moveTo(duration = 600) {
  centred = ui.me;
  const offset = ($('top').getBoundingClientRect().bottom - Math.min(shown, heights().half)) / 2;
  map.ease(ui.me, 15.55, [0, offset], duration);
}
function onFix({ coords }) {
  const first = !ui.me;
  const raw = [coords.longitude, coords.latitude];
  store.write('last', raw);
  ui.me = toGcj(raw);
  $('locate').classList.add('on');
  if (first && $('toast').textContent === '正在定位…') $('toast').classList.remove('show');
  // 第一次用时直接跳过去，免得先闪过别的城市
  if (follow && !ui.sel && !ui.q && (!centred || metres(centred, ui.me) > 50)) moveTo(first && !last ? 0 : 600);
  tick();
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
function toast(text, mapHint = false) {
  $('toast').textContent = text;
  $('toast').classList.toggle('map-hint', mapHint);
  $('toast').classList.add('show');
  clearTimeout(hush);
  hush = setTimeout(() => $('toast').classList.remove('show'), 2400);
}

let resizeTimer;
addEventListener('resize', () => {
  snap(ui.snap);
  clearTimeout(resizeTimer);
  resizeTimer = setTimeout(() => {
    if (ui.sel) focusDetail(byId[ui.sel]);
    else if (follow && ui.me && !ui.q) moveTo(0);
    else settled();
  }, 150);
});
function tick() { // 营业状态和距离会随时间变
  const top = $('body').scrollTop;
  if (ui.sel) renderDetail(byId[ui.sel], top); else renderList(top);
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
