// 讀到哪、看到哪：先記在這台（馬上能用），再送回家裡（換手機、清掉資料也找得回來）。
// book：{leaf, pages}（圖頁書）或 {off, frag, len}（文字書）；video：{pos, dur}。每筆家裡會加上 at（毫秒）。
import { vault } from './vault.js?v=2612222338';

const STORE = 'mypocket.progress';
let data = (() => { try { return JSON.parse(localStorage.getItem(STORE) || 'null'); } catch { return null; } })() || { book: {}, video: {} };
const timers = {};
const listeners = new Set();
const keep = () => { try { localStorage.setItem(STORE, JSON.stringify(data)); } catch { /* 滿了就算了 */ } };

export const progress = {
  get(kind, id) { return data[kind]?.[id] || null; },
  all(kind) { return data[kind] || {}; },
  on(fn) { listeners.add(fn); return () => listeners.delete(fn); },

  // 家裡的和這台的合併：同一本以比較新的為準
  async load() {
    if (!vault.key) return;
    try {
      const home = await vault.sure('/api/progress');
      for (const kind of ['book', 'video']) {
        data[kind] = data[kind] || {};
        for (const [id, v] of Object.entries(home[kind] || {})) {
          if (!data[kind][id] || (v.at || 0) > (data[kind][id].at || 0)) data[kind][id] = v;
        }
      }
      keep();
      listeners.forEach((fn) => fn());
    } catch { /* 離線就用這台的 */ }
  },

  // 翻頁很頻繁：這台馬上記，送回家裡等 1.5 秒沒動再送（now＝離開時立刻送）
  set(kind, id, obj, now = false) {
    data[kind] = data[kind] || {};
    data[kind][id] = { ...obj, at: Date.now() };
    keep();
    clearTimeout(timers[kind + id]);
    const send = () => vault.api(`/api/progress/${kind}/${id}`, { method: 'PUT', body: obj }).catch(() => {});
    if (now) send(); else timers[kind + id] = setTimeout(send, 1500);
  },
};
