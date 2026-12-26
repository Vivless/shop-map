// 高德底图，上面盖一层自己画的画布（店铺、店名、我的位置）。
// 镜头位置自己也存一份：底图没加载出来时，店铺标记和“这一带”的列表照样能用。
const { PI, log, tan, atan, sinh, min, max, log2 } = Math;
const world = ([lng, lat], zoom) => {
  const n = 256 * 2 ** zoom;
  return [(lng + 180) / 360 * n, (1 - log(tan(PI / 4 + lat * PI / 360)) / PI) / 2 * n];
};
const lnglat = ([x, y], zoom) => {
  const n = 256 * 2 ** zoom;
  return [x / n * 360 - 180, atan(sinh(PI * (1 - 2 * y / n))) * 180 / PI];
};

function script(src) {
  return new Promise((ok, fail) => {
    const el = document.createElement('script');
    el.src = src;
    el.onload = () => (window.AMap?.Map ? ok(window.AMap) : fail(new Error('高德没有返回地图程序，检查密钥和域名白名单')));
    el.onerror = () => fail(new Error('连不上高德'));
    document.head.append(el);
  });
}

// 按下时记住手指下的店，拖动、第二根手指或系统取消时撤回预览。
export function createMap(el, { key, code, center, zoom, paint, moved, pressed, cancelled, tapped, held, touched }) {
  const camera = { center, zoom };
  const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');
  const canvas = document.createElement('canvas');
  canvas.className = 'pins';
  el.append(canvas);
  let map = null;
  let layer = null;
  const size = { w: 0, h: 0 };

  function syncSize() {
    size.w = el.clientWidth;
    size.h = el.clientHeight;
    const dpr = min(3, devicePixelRatio || 1);
    if (canvas.width !== size.w * dpr || canvas.height !== size.h * dpr) {
      canvas.width = size.w * dpr;
      canvas.height = size.h * dpr;
      canvas.style.width = `${size.w}px`;
      canvas.style.height = `${size.h}px`;
    }
  }

  function look() {
    if (map) { const c = map.getCenter(); camera.center = [c.lng, c.lat]; camera.zoom = map.getZoom(); }
    return camera;
  }
  function projectAt(at, c, z) {
    if (map) {
      const p = map.lngLatToContainer(at);
      return { x: p.getX(), y: p.getY() };
    }
    const [x, y] = world(at, z);
    const [cx, cy] = world(c, z);
    return { x: x - cx + size.w / 2, y: y - cy + size.h / 2 };
  }
  function render() {
    if (!size.w || !size.h) syncSize();
    const { w, h } = size;
    const dpr = min(3, devicePixelRatio || 1);
    const g = canvas.getContext('2d');
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.clearRect(0, 0, w, h);
    const { center: c, zoom: z } = look();
    const project = (at) => projectAt(at, c, z);
    paint(g, w, h, { center: c, zoom: z, project });
  }
  const redraw = () => (layer ? layer.render() : render());

  const api = {
    center: () => look().center,
    zoom: () => look().zoom,
    redraw,
    project(at) {
      const { center: c, zoom: z } = look();
      return projectAt(at, c, z);
    },
    // 把 at 放到离屏幕中心 [dx, dy] 像素的地方
    ease(at, z, [dx, dy] = [0, 0], duration = 500) {
      const [x, y] = world(at, z);
      const to = lnglat([x - dx, y - dy], z);
      if (map) map.setZoomAndCenter(z, to, !duration || reducedMotion.matches, duration);
      else { camera.center = to; camera.zoom = z; render(); cameraStopped(); }
    },
    fit([west, south], [east, north], pad, limit, duration = 600) {
      const [x1, y1] = world([west, north], 0);
      const [x2, y2] = world([east, south], 0);
      const w = max(60, el.clientWidth - pad.left - pad.right);
      const h = max(60, el.clientHeight - pad.top - pad.bottom);
      const z = min(limit, log2(min(w / max(x2 - x1, 1e-9), h / max(y2 - y1, 1e-9))));
      api.ease(lnglat([(x1 + x2) / 2, (y1 + y2) / 2], 0), z, [(pad.left - pad.right) / 2, (pad.top - pad.bottom) / 2], duration);
    },
  };

  // 点按在抬手时确认，长按满半秒直接进详情。
  const HOLD_MS = 500;
  const down = new Set();
  // 一次手势中底图可能多次报告停下。标记照常跟随，列表只在最后一根手指松开后更新。
  let pendingMove = false;
  function cameraStopped() {
    pendingMove = down.size > 0;
    if (!pendingMove) moved();
  }
  let press = null;
  function cancelPress() {
    clearTimeout(press?.timer);
    press = null;
    cancelled();
  }
  const opt = { passive: true, capture: true };
  el.addEventListener('pointerdown', (e) => {
    down.add(e.pointerId);
    if (down.size > 1) { cancelPress(); touched(); return; }
    const p = { x: e.clientX, y: e.clientY, t: e.timeStamp, id: e.pointerId };
    p.shop = pressed(p.x, p.y);
    p.timer = setTimeout(() => { p.held = true; held(p.shop); }, HOLD_MS);
    press = p;
  }, opt);
  addEventListener('pointermove', (e) => {
    if (press?.id === e.pointerId && Math.hypot(e.clientX - press.x, e.clientY - press.y) > 8) cancelPress();
  }, opt);
  const up = (e) => {
    if (!down.delete(e.pointerId)) return;
    if (!down.size && pendingMove) cameraStopped();
    if (press?.id !== e.pointerId) return;
    clearTimeout(press.timer);
    if (e.type === 'pointerup' && !press.held && e.timeStamp - press.t < HOLD_MS) tapped(press.shop);
    else cancelled();
    press = null;
  };
  addEventListener('pointerup', up, opt);
  addEventListener('pointercancel', up, opt);
  el.addEventListener('contextmenu', (e) => e.preventDefault()); // 长按不要弹出系统菜单
  el.addEventListener('wheel', touched, opt);
  addEventListener('resize', () => { syncSize(); if (!map) render(); });
  const scheme = matchMedia('(prefers-color-scheme: dark)');
  const style = () => scheme.matches ? 'amap://styles/dark' : 'amap://styles/whitesmoke';
  scheme.addEventListener('change', () => {
    map?.setMapStyle(style());
    redraw();
  });
  syncSize();
  render();

  window._AMapSecurityConfig = { securityJsCode: code };
  api.ready = script(`https://webapi.amap.com/maps?v=2.0&key=${key}`).then((AMap) => {
    map = new AMap.Map(el, {
      viewMode: '2D', center: camera.center, zoom: camera.zoom, zooms: [3, 20],
      features: ['bg', 'road', 'building'], // 不要高德自己的商家标注，只看收藏的店
      mapStyle: style(),
      rotateEnable: false, pitchEnable: false, showIndoorMap: false,
    });
    layer = new AMap.CustomLayer(canvas, { zIndex: 200, zooms: [3, 20], alwaysRender: true });
    layer.render = render;
    layer.setMap(map);
    map.on('moveend', cameraStopped);
    map.on('zoomend', cameraStopped);
    map.on('dragstart', touched);
  });
  return api;
}
