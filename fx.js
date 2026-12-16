// 播放頁的全息干擾：照家裡算好的節拍資料擾動（server/beats.py）。不碰 <audio> 的聲音路徑。
// 手法參考開源的切片錯位（PowerGlitch，MIT）與掃描帶，自己寫的輕量版：只動 transform、opacity、text-shadow。
// 文字只做約 1px 的色散和抖一下；大力的撕裂留給封面和畫面上的干擾線。
import { vault } from './vault.js?v=2612170004';

const cache = new Map();   // 曲目 id → { fps, level, beats }
const HIT_MS = 140;        // 一下干擾持續多久
const GAP_MS = 340;        // 兩下至少隔多久（每秒不超過三下，不刺眼）
const STRONG = 0.45;       // 多強的鼓點才撕畫面

async function load(id) {
  if (cache.has(id)) return cache.get(id);
  const d = await vault.api(`/api/music/beat/${id}`, { timeout: 60000 });
  const data = { fps: d.fps, level: Uint8Array.from(atob(d.level), (c) => c.charCodeAt(0)), beats: d.beats };
  cache.set(id, data);
  return data;
}

const rand = (a, b) => a + Math.random() * (b - a);

export function mountFx(root, audio) {
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) return { track() {}, state() {}, destroy() {} };
  root.insertAdjacentHTML('beforeend', '<div class="fx" aria-hidden="true"><i class="fx-band"></i><i class="fx-line"></i><i class="fx-line"></i><i class="fx-line"></i></div>');
  const fx = root.lastElementChild;
  const lines = [...fx.querySelectorAll('.fx-line')];
  let data = null, id = null, raf = 0, playing = false, lastHit = 0, hitEnd = 0, next = 0, prevT = 0, level = -1;

  function setLevel(k) {
    const q = Math.round(k * 10) / 10;
    if (q === level) return;
    level = q;
    root.style.setProperty('--k', q);
  }
  function hit(power, now) {
    lastHit = now;
    hitEnd = now + HIT_MS;
    root.style.setProperty('--dx', `${(0.5 + power * 0.8).toFixed(1)}px`);
    root.style.setProperty('--jx', `${(Math.random() < 0.5 ? -1 : 1) * Math.round(1 + power)}px`);
    for (const t of root.querySelectorAll('.tear')) {
      const h = rand(5, 16), y = rand(0, 100 - h);
      t.style.clipPath = `inset(${y}% 0 ${100 - y - h}% 0)`;
      t.style.transform = `translateX(${(rand(-1, 1) * 16 * power).toFixed(1)}px)`;
    }
    for (const l of lines) {
      l.style.top = `${rand(2, 96).toFixed(1)}%`;
      l.style.height = `${rand(1, 4).toFixed(1)}px`;
      l.style.transform = `translateX(${rand(-12, 12).toFixed(0)}%)`;
    }
    root.classList.add('hit');
  }
  function calm() {
    hitEnd = 0;
    root.classList.remove('hit');
    root.style.setProperty('--dx', '0px');
    root.style.setProperty('--jx', '0px');
  }
  function frame() {
    raf = requestAnimationFrame(frame);
    const now = performance.now();
    if (hitEnd && now > hitEnd) calm();
    if (!data) return;
    const t = audio.currentTime;
    setLevel((data.level[Math.floor(t * data.fps)] || 0) / 255);
    if (t < prevT || t - prevT > 1) { // 拖進度、換頁回來：重新對位置
      next = data.beats.findIndex((b) => b[0] >= t);
      if (next < 0) next = data.beats.length;
    }
    prevT = t;
    while (next < data.beats.length && data.beats[next][0] <= t) {
      const power = data.beats[next++][1];
      if (power >= STRONG && now - lastHit >= GAP_MS) hit(power, now);
    }
  }
  function run() {
    const on = playing && !document.hidden;
    root.classList.toggle('fx-on', on);
    if (on && !raf) raf = requestAnimationFrame(frame);
    if (!on && raf) { cancelAnimationFrame(raf); raf = 0; calm(); setLevel(0); }
  }
  document.addEventListener('visibilitychange', run);

  return {
    track(t, cover) {
      id = t.id; data = null; next = 0; prevT = Infinity; calm(); setLevel(0);
      if (t.coverId) cover.innerHTML = '<i class="tear"></i><i class="tear"></i><i class="tear"></i>';
      load(t.id).then((d) => { if (id === t.id) data = d; }).catch(() => {}); // 家裡算不出來：只剩掃描帶
    },
    state(on) { playing = on; run(); },
    destroy() { playing = false; run(); document.removeEventListener('visibilitychange', run); },
  };
}
