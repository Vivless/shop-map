// 普通门店只画分类图标。选中门店的名称和图标共用一个可点的胶囊。
const FONT = '-apple-system, "PingFang SC", "Noto Sans SC", sans-serif';

function circle(g, x, y, radius, color) {
  g.beginPath();
  g.arc(x, y, radius, 0, Math.PI * 2);
  g.fillStyle = color;
  g.fill();
}

export function createPins(cats) {
  const paths = Object.fromEntries(Object.entries(cats).map(([cat, data]) => [cat, new Path2D(data.path)]));
  const scheme = matchMedia('(prefers-color-scheme: dark)');
  let label = null;

  function icon(g, cat, x, y, size, color) {
    g.save();
    g.translate(x - size / 2, y - size / 2);
    g.scale(size / 24, size / 24);
    g.lineWidth = 2;
    g.lineCap = g.lineJoin = 'round';
    g.strokeStyle = color;
    g.stroke(paths[cat]);
    g.restore();
  }

  function selected(g, pin, w, fill, ink) {
    const { id, name, cat, x, y } = pin;
    const radius = Math.max(17, Math.min(30, 18 + (pin.zoom - 14) * 4));
    const tail = y;
    const head = y - radius * 1.65;
    const center = x;
    label = {
      id,
      left: center - radius - 10,
      top: head - 10,
      width: radius * 2 + 20,
      height: tail + 34 - head,
    };
    g.save();
    g.shadowColor = 'rgb(0 0 0 / .25)';
    g.shadowBlur = 8;
    g.shadowOffsetY = 2;
    g.beginPath();
    const circleY = head + radius;
    g.arc(center, circleY, radius, 0, Math.PI * 2);
    g.moveTo(center - radius * .66, circleY + radius * .75);
    g.lineTo(center, tail);
    g.lineTo(center + radius * .66, circleY + radius * .75);
    g.closePath();
    g.fillStyle = fill;
    g.fill();
    g.restore();
    icon(g, cat, center, circleY, radius * 1.35, ink);
    g.font = '600 14px ' + FONT;
    const width = Math.min(w - 16, Math.ceil(g.measureText(name).width) + 20);
    g.textAlign = 'center';
    // 店名落在底图上，用标记底色与当前主题形成对比。
    g.fillStyle = fill;
    g.fillText(name, center, tail + 23, width);
  }

  return {
    paint(g, w, h, zoom, pins, sel, me) {
      label = null;
      const fill = scheme.matches ? '#fff' : '#000';
      const ink = scheme.matches ? '#000' : '#fff';
      const radius = Math.max(4, Math.min(15, 4 + (zoom - 11) * 3.5));
      const picked = pins.find((p) => p.id === sel);
      g.save();
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      g.font = '600 10px ' + FONT;
      // 由远到近画，避免相邻门店盖住最近的店。
      for (let i = pins.length - 1; i >= 0; i--) {
        const p = pins[i];
        if (p === picked || p.x < -32 || p.x > w + 32 || p.y < -32 || p.y > h + 32) continue;
        g.globalAlpha = p.dim ? 0.5 : 1;
        circle(g, p.x, p.y, radius, fill);
        g.strokeStyle = ink;
        g.lineWidth = 1.5;
        g.stroke();
        if (radius >= 9) icon(g, p.cat, p.x, p.y, radius * 1.25, ink);
        if (p.count > 1) {
          const x = p.x + radius * 0.8;
          const y = p.y - radius * 0.8;
          circle(g, x, y, 8.5, fill);
          g.stroke();
          g.fillStyle = ink;
          g.fillText(p.count, x, y + 0.5);
        }
        if (p.been) {
          const x = p.x - radius * 0.8;
          const y = p.y + radius * 0.8;
          circle(g, x, y, 6, ink);
          g.beginPath();
          g.moveTo(x - 3, y);
          g.lineTo(x - 1, y + 2);
          g.lineTo(x + 3, y - 3);
          g.strokeStyle = fill;
          g.lineWidth = 1.7;
          g.lineCap = 'round';
          g.lineJoin = 'round';
          g.stroke();
        }
      }
      g.globalAlpha = 1;
      if (me) {
        g.globalAlpha = 0.16;
        circle(g, me.x, me.y, 22, fill);
        g.globalAlpha = 1;
        circle(g, me.x, me.y, 8, ink);
        circle(g, me.x, me.y, 6, fill);
      }
      if (picked) selected(g, { ...picked, zoom }, w, fill, ink);
      g.restore();
    },
    hit(x, y, pins) {
      if (label && x >= label.left && x <= label.left + label.width && y >= label.top && y <= label.top + label.height) return label.id;
      let closest = null;
      let distance = 26;
      for (const p of pins) {
        const d = Math.hypot(p.x - x, p.y - y);
        if (d < distance) {
          closest = p.id;
          distance = d;
        }
      }
      if (!closest) return null;
      const target = pins.find((p) => p.id === closest);
      const overlap = pins.filter((p) => Math.hypot(p.x - target.x, p.y - target.y) < 1).map((p) => p.id);
      return overlap.length > 1 ? overlap : closest;
    },
  };
}
