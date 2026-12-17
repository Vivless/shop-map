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

// paint(画笔, 宽, 高) 负责画店铺；moved 在镜头停下后调用；tapped(x, y) 是点按；touched 是用户自己动了地图
export function createMap(el, { key, code, center, zoom, paint, moved, tapped, touched }) {
  const camera = { center, zoom };
  const canvas = document.createElement('canvas');
  canvas.className = 'pins';
  el.append(canvas);
  let map = null;
  let layer = null;

  function look() {
    if (map) { const c = map.getCenter(); camera.center = [c.lng, c.lat]; camera.zoom = map.getZoom(); }
    return camera;
  }
  function render() {
    const { clientWidth: w, clientHeight: h } = el;
    const dpr = min(3, devicePixelRatio || 1);
    if (canvas.width !== w * dpr || canvas.height !== h * dpr) {
      canvas.width = w * dpr; canvas.height = h * dpr;
      canvas.style.width = `${w}px`; canvas.style.height = `${h}px`;
    }
    const g = canvas.getContext('2d');
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.clearRect(0, 0, w, h);
    paint(g, w, h);
  }
  const redraw = () => (layer ? layer.render() : render());

  const api = {
    center: () => look().center,
    zoom: () => look().zoom,
    redraw,
    project(at) {
      const { center: c, zoom: z } = look();
      const [x, y] = world(at, z);
      const [cx, cy] = world(c, z);
      return { x: x - cx + el.clientWidth / 2, y: y - cy + el.clientHeight / 2 };
    },
    // 把 at 放到离屏幕中心 [dx, dy] 像素的地方
    ease(at, z, [dx, dy] = [0, 0], duration = 500) {
      const [x, y] = world(at, z);
      const to = lnglat([x - dx, y - dy], z);
      if (map) map.setZoomAndCenter(z, to, !duration, duration);
      else { camera.center = to; camera.zoom = z; render(); moved(); }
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

  el.addEventListener('touchstart', (e) => { if (e.touches.length > 1) touched(); }, { passive: true, capture: true });
  el.addEventListener('wheel', touched, { passive: true, capture: true });
  addEventListener('resize', () => { if (!map) render(); });
  // 底图没出来之前，点标记也要有反应
  el.addEventListener('click', (e) => { if (!map) tapped(e.clientX, e.clientY); });
  render();

  window._AMapSecurityConfig = { securityJsCode: code };
  api.ready = script(`https://webapi.amap.com/maps?v=2.0&key=${key}`).then((AMap) => {
    map = new AMap.Map(el, {
      viewMode: '2D', center: camera.center, zoom: camera.zoom, zooms: [3, 20],
      features: ['bg', 'road', 'building'], // 不要高德自己的商家标注，只看收藏的店
      rotateEnable: false, pitchEnable: false, showIndoorMap: false,
    });
    layer = new AMap.CustomLayer(canvas, { zIndex: 200, zooms: [3, 20], alwaysRender: false });
    layer.render = render;
    layer.setMap(map);
    map.on('moveend', moved);
    map.on('zoomend', moved);
    map.on('dragstart', touched);
    map.on('click', (e) => tapped(e.pixel.x, e.pixel.y));
  });
  return api;
}
