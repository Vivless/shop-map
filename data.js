// 店铺清单和高德密钥。本地直接读原文件；放到网上的是加密后的 data.enc，要输一次密码，之后这台设备会记住。
export const PUBLISHED = true; // 发布脚本会改成 true
const $ = (id) => document.getElementById(id);
const bytes = (text) => Uint8Array.from(atob(text), (c) => c.charCodeAt(0));
const base64 = (data) => btoa(String.fromCharCode(...data));

async function derive(pass, box) {
  const base = await crypto.subtle.importKey('raw', new TextEncoder().encode(pass), 'PBKDF2', false, ['deriveBits']);
  return new Uint8Array(await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: bytes(box.salt), iterations: box.iterations }, base, 256));
}
async function decrypt(box, raw) {
  const key = await crypto.subtle.importKey('raw', raw, 'AES-GCM', false, ['decrypt']);
  return JSON.parse(new TextDecoder().decode(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: bytes(box.iv) }, key, bytes(box.data))));
}

async function get(file) {
  const res = await fetch(file);
  if (!res.ok) throw new Error(`${file} ${res.status}`);
  return res.json();
}

// 苹果手机上，浏览器里的网页一周没打开就会被清掉记录；放到主屏幕的不会
const iphone = /iPhone|iPad/.test(navigator.userAgent) || (/Mac/.test(navigator.userAgent) && navigator.maxTouchPoints > 1);

function ask(box) {
  if (iphone && !navigator.standalone) $('wrong').textContent = '建议先“添加到主屏幕”，从图标打开再输密码，手机才会一直记住';
  $('lock').hidden = false;
  return new Promise((done) => {
    $('lock').addEventListener('submit', async (e) => {
      e.preventDefault();
      const pass = $('pass').value.toLowerCase().replace(/[^a-z0-9]/g, ''); // 大小写、空格和横线都不计较
      if (!pass) return;
      $('wrong').textContent = '正在打开…';
      const raw = await derive(pass, box);
      try {
        const data = await decrypt(box, raw);
        try { localStorage.setItem('key', base64(raw)); } catch { /* 存不了就下次再输 */ }
        $('lock').remove();
        done(data);
      } catch { $('wrong').textContent = '密码不对，再看一下'; $('pass').select(); }
    });
  });
}

export async function load() {
  try {
    if (!PUBLISHED) return { shops: await get('shops.json'), ...await import('./config.js') };
    const box = await get('data.enc');
    let saved = null;
    try { saved = localStorage.getItem('key'); } catch { /* 读不了就当没存过 */ }
    if (saved) { try { return await decrypt(box, bytes(saved)); } catch { /* 密码换过了，重新输 */ } }
    return await ask(box);
  } catch (err) {
    $('failed').hidden = false;
    throw err;
  }
}
