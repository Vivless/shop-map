// 店铺和高德底图用高德坐标（GCJ-02），手机定位给的是 WGS-84，两者差几百米，要换算。
const A = 6378245;
const EE = 0.006693421622965943;
const { sin, cos, sqrt, abs, PI } = Math;

// 境外不加偏移。只粗分：国境外的大框，以及和海南同纬度的泰国、越南、老挝
const abroad = (lng, lat) => lng < 72 || lng > 137.9 || lat < 3.8 || lat > 53.6 || (lat < 21.5 && lng < 108.3);

export function toGcj([lng, lat]) {
  if (abroad(lng, lat)) return [lng, lat];
  const x = lng - 105;
  const y = lat - 35;
  const wave = (20 * sin(6 * x * PI) + 20 * sin(2 * x * PI)) * 2 / 3;
  const dLat = -100 + 2 * x + 3 * y + 0.2 * y * y + 0.1 * x * y + 0.2 * sqrt(abs(x)) + wave
    + (20 * sin(y * PI) + 40 * sin(y / 3 * PI)) * 2 / 3 + (160 * sin(y / 12 * PI) + 320 * sin(y * PI / 30)) * 2 / 3;
  const dLng = 300 + x + 2 * y + 0.1 * x * x + 0.1 * x * y + 0.1 * sqrt(abs(x)) + wave
    + (20 * sin(x * PI) + 40 * sin(x / 3 * PI)) * 2 / 3 + (150 * sin(x / 12 * PI) + 300 * sin(x / 30 * PI)) * 2 / 3;
  const r = lat / 180 * PI;
  const m = 1 - EE * sin(r) ** 2;
  return [lng + dLng * 180 / (A / sqrt(m) * cos(r) * PI), lat + dLat * 180 / (A * (1 - EE) / (m * sqrt(m)) * PI)];
}

export function metres([x1, y1], [x2, y2]) {
  const k = PI / 180;
  const h = sin((y2 - y1) * k / 2) ** 2 + cos(y1 * k) * cos(y2 * k) * sin((x2 - x1) * k / 2) ** 2;
  return 12742000 * Math.asin(sqrt(h));
}
