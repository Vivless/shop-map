// 把高德的营业时间文字（如“周一,周三至周日 11:00-14:00,17:00-02:00；周二 …”）换算成此刻的营业状态。
const DAY = '日一二三四五六';

function week(text) {
  const days = Array.from({ length: 7 }, () => []);
  for (const part of text.split('；')) {
    const spans = [...part.matchAll(/(\d{1,2}):(\d\d)-(\d{1,2}):(\d\d)/g)].map((m) => {
      const from = +m[1] * 60 + +m[2];
      const to = +m[3] * 60 + +m[4];
      return [from, to <= from ? to + 1440 : to];
    });
    const which = part.trim().split(' ')[0];
    for (const item of which === '每天' ? ['周一至周日'] : which.split(',')) {
      const [a, b = a] = item.split('至').map((d) => DAY.indexOf(d.at(-1)));
      if (a < 0 || b < 0) continue;
      for (let d = a; ; d = (d + 1) % 7) {
        days[d].push(...spans);
        if (d === b) break;
      }
    }
  }
  return days;
}

const clock = (m) => {
  const t = m === 1440 ? m : m % 1440;
  return `${String(Math.floor(t / 60)).padStart(2, '0')}:${String(t % 60).padStart(2, '0')}`;
};

export function status(text, now = new Date()) {
  if (!text) return null;
  const local = new Date(now.getTime() + 8 * 3600e3); // 店都在国内，统一按北京时间算
  const day = local.getUTCDay();
  const min = local.getUTCHours() * 60 + local.getUTCMinutes();
  const days = week(text);
  if (!days.some((d) => d.length)) {
    return /\d{1,2}:\d\d-\d{1,2}:\d\d/.test(text) ? { open: null, text: '待确认', more: '' } : null;
  }

  const running = [...days[day].map(([a, b]) => [a, b]), ...days[(day + 6) % 7].map(([a, b]) => [a - 1440, b - 1440])]
    .filter(([a, b]) => a <= min && min < b)
    .sort((x, y) => y[1] - x[1])[0];
  if (running) {
    if (running[1] - running[0] >= 1440) return { open: true, text: '24 小时营业', more: '' };
    const soon = running[1] - min <= 45;
    const again = running[0] >= 0 && days[day].map(([a]) => a).filter((a) => a >= running[1]).sort((x, y) => x - y)[0];
    if (again) return { open: true, soon, text: soon ? '快休息了' : '营业中', more: `${clock(running[1])} 休息，${clock(again)} 再开` };
    return { open: true, soon, text: soon ? '快打烊了' : '营业中', more: `${clock((running[1] + 1440) % 1440 || 1440)} 打烊` };
  }
  for (let i = 0; i < 8; i++) {
    const next = days[(day + i) % 7].map(([a]) => a).filter((a) => i > 0 || a > min).sort((x, y) => x - y)[0];
    if (next === undefined) continue;
    const when = i === 0 ? '' : i === 1 ? '明天 ' : `周${DAY[(day + i) % 7]} `;
    return { open: false, text: '休息中', more: `${when}${clock(next)} 开门` };
  }
  return null;
}
