// 節拍：家裡先算好的音量與鼓點（server/beats.py），照播放位置讀出來。不碰 <audio> 的聲音路徑（接 Web Audio 會停掉背景播放）。
// 播放頁的干擾（fx.js）和背景粒子（particles.js）共用這一份，兩邊才會同一拍動。
import { vault } from './vault.js?v=2612222338';
import { player } from './player.js?v=2612222338';

const DECAY = 0.13; // 一拍的餘波多久退掉（秒）
const cache = new Map();
const listeners = new Set();
let id = null, data = null, next = 0, prevT = Infinity, at = 0;

async function load(tid) {
  if (cache.has(tid)) return cache.get(tid);
  const d = await vault.sure(`/api/music/beat/${tid}`, { timeout: 60000 }, () => id === tid);
  const level = Uint8Array.from(atob(d.level), (c) => c.charCodeAt(0));
  // 先把整首的鼓點餘波算成一條，之後隨時可以問「0.8 秒前有多強」（唱盤的漣漪就是這樣來的）
  const env = new Float32Array(Math.ceil((level.length / d.fps) * 60) + 60);
  for (const [t, p] of d.beats) {
    const v = 0.25 + 0.75 * p;
    for (let i = Math.max(0, Math.round(t * 60)), k = 0; i < env.length && k < 50; i++, k++) env[i] = Math.max(env[i], v * Math.exp(-k / 60 / DECAY));
  }
  const out = { fps: d.fps, level, beats: d.beats, env };
  if (cache.size > 12) cache.delete(cache.keys().next().value);
  cache.set(tid, out);
  return out;
}

function want() {
  const t = player.current;
  if (!t || document.hidden || !player.touched || t.id === id) return;
  id = t.id;
  data = null;
  prevT = Infinity;
  load(t.id).then((d) => { if (id === t.id) data = d; }).catch(() => { if (id === t.id) id = null; });
}
player.on((w) => { if (w === 'track' || w === 'state') want(); });
document.addEventListener('visibilitychange', want);

export const beat = {
  level: 0, // 現在多大聲 0..1
  env: 0,   // 剛過去那一拍還剩多少 0..1
  get ready() { return !!data; },
  get count() { return data ? data.beats.length : -1; },
  on(fn) { listeners.add(fn); return () => listeners.delete(fn); },
  // 某一秒的鼓點餘波／音量
  envAt(sec) { return data && sec >= 0 ? data.env[Math.round(sec * 60)] || 0 : 0; },
  levelAt(sec) { return data && sec >= 0 ? (data.level[Math.floor(sec * data.fps)] || 0) / 255 : 0; },
  // 每格叫一次（同一格重複叫不會重算）；剛好踩到的鼓點會通知出去
  update(now) {
    if (now - at < 3) return;
    at = now;
    if (!data || !player.playing) { this.level *= 0.9; this.env *= 0.86; return; }
    const t = player.audio.currentTime;
    this.level = this.levelAt(t);
    this.env = this.envAt(t);
    if (t < prevT || t - prevT > 1) { // 拖進度、換頁回來：重新對位置
      next = data.beats.findIndex((b) => b[0] >= t);
      if (next < 0) next = data.beats.length;
    }
    prevT = t;
    while (next < data.beats.length && data.beats[next][0] <= t) {
      const [bt, p] = data.beats[next++];
      if (t - bt < 0.25) listeners.forEach((fn) => fn(p, now)); // 落後太多的不補打
    }
  },
};
