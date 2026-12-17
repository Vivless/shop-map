// 画店铺标记：缩得小时是圆点，放大后是图标，再放大出现店名。店名只放在空地上，不压住别家。
const FONT = '-apple-system, BlinkMacSystemFont, "PingFang SC", "Noto Sans SC", sans-serif';
const SIZE = 34; // 图标原图边长
const scale = (z, [z1, v1], [z2, v2]) => v1 + (v2 - v1) * Math.max(0, Math.min(1, (z - z1) / (z2 - z1)));

function badge({ color, path }, near) {
  const c = document.createElement('canvas');
  const px = 4;
  c.width = c.height = SIZE * px;
  const g = c.getContext('2d');
  g.scale(px, px);
  g.shadowColor = 'rgb(0 0 0 / .28)'; g.shadowBlur = 3 * px; g.shadowOffsetY = px;
  g.beginPath(); g.arc(17, 17, 14, 0, 7); g.fillStyle = '#fff'; g.fill();
  g.shadowColor = 'transparent';
  g.beginPath(); g.arc(17, 17, 12.5, 0, 7);
  if (near) { g.strokeStyle = color; g.lineWidth = 1.4; g.setLineDash([3, 2.2]); g.stroke(); g.setLineDash([]); } else { g.fillStyle = color; g.fill(); }
  g.translate(9, 9); g.scale(16 / 24, 16 / 24);
  g.strokeStyle = near ? color : '#fff'; g.lineWidth = 2.2; g.lineCap = g.lineJoin = 'round';
  g.stroke(new Path2D(path));
  return c;
}

export function createPins(cats) {
  const badges = {};
  for (const cat in cats) badges[cat] = [badge(cats[cat], false), badge(cats[cat], true)];
  const wrapped = new Map();
  let names = []; // 这一帧画出来的店名位置，点店名也算点到

  function lines(g, text, font) { // 每行最多 8 个汉字宽
    const id = font + text;
    if (wrapped.has(id)) return wrapped.get(id);
    g.font = font;
    const size = parseFloat(font.match(/([\d.]+)px/)[1]);
    const out = [];
    let line = '';
    for (const part of text.match(/[\x21-\x7e\u00c0-\u024f]+\s*|./gu) ?? []) {
      if (line && g.measureText(line + part).width > size * 8.2) { out.push(line.trim()); line = part; } else line += part;
    }
    if (line.trim()) out.push(line.trim());
    const box = { rows: out, w: Math.max(...out.map((l) => g.measureText(l).width)), h: out.length * size * 1.25, step: size * 1.25 };
    wrapped.set(id, box);
    return box;
  }
  function write(g, { rows, w, h, step }, x, y, align) {
    g.textAlign = align; g.textBaseline = 'middle'; g.lineJoin = 'round';
    g.lineWidth = 3.5; g.strokeStyle = 'rgb(255 255 255 / .95)'; g.fillStyle = '#182326';
    const tx = align === 'left' ? x : align === 'right' ? x + w : x + w / 2;
    rows.forEach((r, i) => { const ty = y + step * (i + 0.5); g.strokeText(r, tx, ty); g.fillText(r, tx, ty); });
  }

  return {
    // pins: [{ id, name, cat, near, dim, x, y }]
    paint(g, w, h, zoom, pins, sel, me) {
      names = [];
      const seen = pins.filter((p) => p.x > -160 && p.x < w + 160 && p.y > -60 && p.y < h + 60);
      const picked = seen.find((p) => p.id === sel);
      const rest = seen.filter((p) => p !== picked);
      const icons = zoom >= 14.6;
      const k = scale(zoom, [14.6, 0.55], [17, 0.95]);
      const r = icons ? 14 * k : scale(zoom, [9, 3.5], [14.6, 6.5]);

      for (const p of rest) {
        g.globalAlpha = p.dim ? 0.45 : 1;
        if (icons) { const s = SIZE * k; g.drawImage(badges[p.cat][p.near ? 1 : 0], p.x - s / 2, p.y - s / 2, s, s); } else {
          g.beginPath(); g.arc(p.x, p.y, r, 0, 7); g.fillStyle = cats[p.cat].color; g.fill();
          g.lineWidth = 1.5; g.strokeStyle = '#fff'; g.stroke();
        }
      }
      g.globalAlpha = 1;

      const taken = rest.map((p) => [p.x - r, p.y - r, p.x + r, p.y + r]);
      const free = (b) => taken.every((t) => b[0] > t[2] || b[2] < t[0] || b[1] > t[3] || b[3] < t[1]);
      if (picked) {
        const t = lines(g, picked.name, `600 14px ${FONT}`);
        const left = picked.x + 24 + t.w > w - 6 && picked.x - 24 - t.w > 6;
        const x = left ? picked.x - 24 - t.w : picked.x + 24;
        taken.push([picked.x - 19, picked.y - 19, picked.x + 19, picked.y + 19], [x - 3, picked.y - t.h / 2, x + t.w + 3, picked.y + t.h / 2]);
        picked.label = [t, x, picked.y - t.h / 2, left ? 'right' : 'left'];
      }
      if (zoom >= 15) {
        const font = `500 12px ${FONT}`;
        for (const p of [...rest].sort((a, b) => a.dim - b.dim)) {
          const t = lines(g, p.name, font);
          const gap = r + 4;
          const spot = [
            [p.x + gap, p.y - t.h / 2, 'left'], [p.x - gap - t.w, p.y - t.h / 2, 'right'],
            [p.x - t.w / 2, p.y + gap - 1, 'center'], [p.x - t.w / 2, p.y - gap - t.h + 1, 'center'],
          ].find(([x, y]) => free([x - 2, y, x + t.w + 2, y + t.h]));
          if (!spot) continue;
          const [x, y, align] = spot;
          const box = [x - 2, y, x + t.w + 2, y + t.h];
          taken.push(box);
          names.push({ id: p.id, box });
          g.globalAlpha = p.dim ? 0.5 : 1;
          g.font = font;
          write(g, t, x, y, align);
        }
        g.globalAlpha = 1;
      }
      if (me) {
        g.beginPath(); g.arc(me.x, me.y, 10.5, 0, 7); g.fillStyle = 'rgb(0 0 0 / .16)'; g.fill();
        g.beginPath(); g.arc(me.x, me.y, 9, 0, 7); g.fillStyle = '#fff'; g.fill();
        g.beginPath(); g.arc(me.x, me.y, 6, 0, 7); g.fillStyle = '#1d78f2'; g.fill();
      }
      if (picked) {
        const s = SIZE * 1.35;
        g.drawImage(badges[picked.cat][picked.near ? 1 : 0], picked.x - s / 2, picked.y - s / 2, s, s);
        g.font = `600 14px ${FONT}`;
        write(g, ...picked.label);
      }
    },
    // 点到了哪家：先看图标，再看店名
    hit(x, y, pins) {
      const near = pins.map((p) => [p.id, Math.hypot(p.x - x, p.y - y)]).sort((a, b) => a[1] - b[1])[0];
      if (near && near[1] < 22) return near[0];
      return names.find(({ box }) => x > box[0] - 4 && x < box[2] + 4 && y > box[1] - 4 && y < box[3] + 4)?.id ?? null;
    },
  };
}
