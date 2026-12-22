// 封面：抓過一次就留在這台（Cache Storage）。
// 媒體票每天換，直接用網址的話每天都要重抓一輪；這裡用「封面代號＠大小」當鑰匙，換票、換隧道都不用重來，離線也看得到。
// 也順便算出每張封面的主色，給粒子染色。
import { vault } from './vault.js?v=2612230009';

const STORE = 'mypocket-covers-1';
const LANES = 6; // 同時向家裡拿幾張
const urls = new Map();   // 代號@大小 → blob 網址
const jobs = new Map();
const tints = new Map();
let store;
const open = () => (store ??= (globalThis.caches ? caches.open(STORE).catch(() => null) : Promise.resolve(null)));

// 輪到下一張時挑「眼前的」：離畫面正中間最近的先，看不到的往後，已經離開那一頁的最後。
// 照先後排的話，連換幾頁就得等前面幾頁的封面都抓完
let busy = 0;
const line = [];         // 排隊中的 { key, go }
const spot = new Map();  // 代號@大小 → 要畫在哪一格（沒記的是播放條、粒子要的，先給）
function far(key) {
  const el = spot.get(key);
  if (!el) return 0;
  if (!el.isConnected) return 1e6;
  const r = el.getBoundingClientRect();
  const out = !r.width || r.right < 0 || r.left > innerWidth || r.bottom < 0 || r.top > innerHeight;
  return Math.hypot((r.left + r.right - innerWidth) / 2, (r.top + r.bottom - innerHeight) / 2) + (out ? 1e5 : 0);
}
async function lane(key, fn) {
  if (busy >= LANES) await new Promise((go) => line.push({ key, go }));
  busy++;
  try { return await fn(); } finally {
    busy--;
    if (line.length) {
      const d = line.map((j) => far(j.key));
      line.splice(d.indexOf(Math.min(...d)), 1)[0].go();
    }
  }
}

async function blobOf(key) {
  const [id, size] = key.split('@');
  const name = `https://cover.local/${key}`;
  const c = await open();
  const hit = await c?.match(name).catch(() => null);
  if (hit) return hit.blob();
  await vault.ensureTicket(60e3);
  // 家裡一時忙不過來就等一下再要，不要留一格空的。
  // no-store：鎖定畫面會用同一個網址先抓一次（player.js 的 mediaSession），那份沒帶來源，瀏覽器拿它回給這裡就整個擋掉，封面永遠空白
  let res;
  for (let i = 0; ; i++) {
    res = await lane(key, () => fetch(vault.cover(id, size), { cache: 'no-store' })).catch(() => null);
    if (res?.ok) break;
    if (i >= 2 || res?.status === 404) throw new Error(`cover ${res?.status || '連不到'}`);
    await new Promise((r) => setTimeout(r, 700 * (i + 1)));
  }
  const blob = await res.blob();
  c?.put(name, new Response(blob, { headers: { 'Content-Type': blob.type || 'image/jpeg' } })).catch(() => {});
  return blob;
}

const lazy = 'IntersectionObserver' in window ? new IntersectionObserver((es) => {
  for (const e of es) if (e.isIntersecting) { lazy.unobserve(e.target); covers.paint(e.target); }
}, { rootMargin: '400px 0px' }) : null;

export const covers = {
  now: (id, size) => urls.get(`${id}@${size}`) || '',
  get(id, size) {
    const key = `${id}@${size}`;
    if (urls.has(key)) return Promise.resolve(urls.get(key));
    if (!jobs.has(key)) {
      jobs.set(key, blobOf(key).then((b) => { const u = URL.createObjectURL(b); urls.set(key, u); return u; }).finally(() => { jobs.delete(key); spot.delete(key); }));
    }
    return jobs.get(key);
  },
  // 給樣板用的屬性：<img ${covers.at(id, 320)}> 或 <span ${covers.at(id, 96)}>；畫完再 fill()
  at: (id, size) => (id ? `data-cv="${id}@${size}"` : ''),
  paint(el) {
    const key = el.dataset.cv;
    if (!key || el.cvDone === key) return;
    const set = (u) => {
      if (el.dataset.cv !== key) return;
      el.cvDone = key;
      if (el.tagName === 'IMG') el.src = u; else el.style.backgroundImage = `url(${u})`;
    };
    const u = urls.get(key);
    if (u) { set(u); return; }
    const [id, size] = key.split('@');
    spot.set(key, el);
    this.get(id, size).then(set).catch(() => { waiting.add(el); refill(); });
  },
  fill(root) { root.querySelectorAll('[data-cv]').forEach((el) => this.paint(el)); },
  // 長清單：捲到附近才拿
  fillLazy(root) { root.querySelectorAll('[data-cv]').forEach((el) => { const u = urls.get(el.dataset.cv); if (u || !lazy) this.paint(el); else lazy.observe(el); }); },

  // 封面的代表色（0..1）：鮮豔的地方份量重；整張黑白就回 null
  async tint(id) {
    if (!id) return null;
    if (tints.has(id)) return tints.get(id);
    let out = null;
    try {
      const img = new Image();
      img.src = await this.get(id, 96);
      await img.decode();
      const S = 16, cv = document.createElement('canvas');
      cv.width = cv.height = S;
      const c = cv.getContext('2d', { willReadFrequently: true });
      c.drawImage(img, 0, 0, S, S);
      const d = c.getImageData(0, 0, S, S).data;
      let r = 0, g = 0, b = 0, w = 0;
      for (let i = 0; i < d.length; i += 4) {
        const hi = Math.max(d[i], d[i + 1], d[i + 2]), lo = Math.min(d[i], d[i + 1], d[i + 2]);
        const k = ((hi - lo) / 255) ** 1.5 * (hi / 255) + 1e-4;
        r += d[i] * k; g += d[i + 1] * k; b += d[i + 2] * k; w += k;
      }
      const m = Math.max(r, g, b) || 1, lo = Math.min(r, g, b);
      if ((m - lo) / m > 0.16) out = [r / m, g / m, b / m].map((v) => Math.min(1, 0.12 + v * 0.95));
    } catch { return null; }
    tints.set(id, out);
    return out;
  },
};

// 剛才沒拿到的（隧道斷了一下、家裡忙不過來）：家裡一回話就補。同一張最多補六輪，免得壞掉的一直要
const waiting = new Set(), rounds = new Map();
let filling = null;
function refill() {
  filling ??= vault.settle().then(() => new Promise((r) => setTimeout(r, 700))).then(() => {
    filling = null;
    const els = [...waiting].filter((el) => el.isConnected && (rounds.get(el.dataset.cv) || 0) < 6);
    waiting.clear();
    for (const k of new Set(els.map((el) => el.dataset.cv))) rounds.set(k, (rounds.get(k) || 0) + 1);
    els.forEach((el) => covers.paint(el));
  });
}
