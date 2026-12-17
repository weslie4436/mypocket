// 播放頁的全息干擾：照家裡算好的節拍資料擾動（server/beats.py）。不碰 <audio> 的聲音路徑。
// 每一拍都有反應：封面彈一下、往外推一圈回聲框、四邊的聲紋短柱伸長、干擾塊閃過；重拍再加
// 撕裂、紅青分色、文字錯位和一陣光粒。畫在一張疊在最上面的 canvas＋封面自己的 transform。
import { vault } from './vault.js?v=2612180026';

const cache = new Map();   // 曲目 id → { fps, level, beats }
const HIT_MS = 160;        // 重拍的撕裂持續多久
const GAP_MS = 340;        // 兩次撕裂至少隔多久（每秒不超過三下，不刺眼）
const STRONG = 0.4;        // 多強的鼓點才撕畫面
const PULSE_GAP = 110;     // 一般拍點的最小間隔
const DECAY = 120;         // 拍點餘波的衰減時間（ms）
const CYAN = '90,225,255', PINK = '255,60,140', WHITE = '225,250,255';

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
  root.insertAdjacentHTML('beforeend', '<div class="fx" aria-hidden="true"><i class="fx-band"></i><canvas class="fx-cv"></canvas></div>');
  const fx = root.lastElementChild;
  const cv = fx.querySelector('canvas');
  const ctx = cv.getContext('2d');
  let data = null, id = null, raf = 0, playing = false, level = -1;
  let lastHit = 0, hitEnd = 0, restut = 0, lastPulse = 0, next = 0, prevT = 0;
  let env = 0, kSm = 0, lastNow = 0, phase = 0, power = 0;
  let W = 0, H = 0, cover = null, cr = null, ghosts = [], tears = [], slabs = [], rings = [], bits = [];
  const seed = Array.from({ length: 96 }, Math.random); // 聲紋每一根的個性

  function measure() {
    const r = fx.getBoundingClientRect();
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    W = Math.round(r.width); H = Math.round(r.height);
    if (cv.width !== Math.round(W * dpr) || cv.height !== Math.round(H * dpr)) { cv.width = Math.round(W * dpr); cv.height = Math.round(H * dpr); }
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    cr = null;
    if (cover && cover.offsetWidth) cr = { x: cover.offsetLeft, y: cover.offsetTop, w: cover.offsetWidth, h: cover.offsetHeight };
  }
  const ro = new ResizeObserver(measure);
  ro.observe(fx);

  function setLevel(k) {
    const q = Math.round(k * 10) / 10;
    if (q === level) return;
    level = q;
    root.style.setProperty('--k', q);
  }
  function tear(p) {
    for (const t of tears) {
      const h = rand(4, 20), y = rand(0, 100 - h);
      t.style.clipPath = `inset(${y}% 0 ${100 - y - h}% 0)`;
      t.style.transform = `translateX(${(rand(-1, 1) * 30 * p).toFixed(1)}px)`;
    }
    const dir = Math.random() < 0.5 ? -1 : 1;
    root.style.setProperty('--jx', `${dir * Math.round(2 + p * 3)}px`);
    root.style.setProperty('--sk', `${(-dir * p * 7).toFixed(1)}deg`);
  }
  // 干擾塊：一拍丟幾條，跟著餘波淡掉，中途會跳位置
  function spawn(p) {
    const n = 2 + Math.round(p * 5);
    slabs = [];
    for (let i = 0; i < n; i++) {
      const w = rand(0.25, 1) * W;
      slabs.push({ y: rand(0, H), h: rand(1.5, 5 + p * 24), x: rand(-0.1, 1) * (W - w * 0.6), w, c: [CYAN, PINK, CYAN, WHITE][i % 4], a: rand(0.08, 0.2) });
    }
  }
  function pulse(p, now) {
    lastPulse = now;
    power = p;
    env = Math.max(env, 0.35 + 0.65 * p);
    spawn(p);
    rings.push({ age: 0, strong: false });
    if (rings.length > 8) rings.shift();
    burst(10 + Math.round(p * 10), 0.07);
  }
  // 光粒：從封面四邊往外噴的方形光點
  function burst(n, speed) {
    if (!cr) return;
    const k = Math.max(0.45, Math.min(1, cr.w / 240));
    for (let i = 0; i < n * k; i++) {
      const side = i % 4, u = Math.random(), v = speed * k * rand(0.4, 1.4), j = rand(-0.02, 0.02);
      bits.push({ x: cr.x + cr.w * (side === 1 ? 1 : side === 3 ? 0 : u), y: cr.y + cr.h * (side === 0 ? 0 : side === 2 ? 1 : u),
        vx: side === 1 ? v : side === 3 ? -v : j, vy: side === 0 ? -v : side === 2 ? v : j,
        age: 0, size: rand(2, 6) * k, c: Math.random() < 0.2 ? PINK : WHITE });
    }
    if (bits.length > 220) bits.splice(0, bits.length - 220);
  }
  function hit(p, now) {
    lastHit = now;
    hitEnd = now + HIT_MS;
    restut = now + HIT_MS / 2;
    root.style.setProperty('--dx', `${(1 + p * 2).toFixed(1)}px`);
    tear(p);
    rings.push({ age: 0, strong: true });
    burst(34 + Math.round(p * 26), 0.15);
    root.classList.add('hit');
  }
  function calm() {
    hitEnd = 0; restut = 0;
    root.classList.remove('hit');
    root.style.setProperty('--dx', '0px');
    root.style.setProperty('--jx', '0px');
    root.style.setProperty('--sk', '0deg');
  }
  function coverFx() {
    if (!cover) return;
    const on = env > 0.03;
    cover.style.transform = on ? `scale(${(1 + env * 0.05).toFixed(4)})` : '';
    ghosts.forEach((g, i) => {
      g.style.opacity = on ? (env * 0.85).toFixed(2) : '0';
      if (on) g.style.transform = `translateX(${((i ? 1 : -1) * (1.5 + env * 9)).toFixed(1)}px)`;
    });
  }
  // 回聲框：從封面邊緣往外推、邊推邊淡；重拍那圈更遠更亮，帶一道洋紅
  function echo() {
    const reach = Math.min(1, cr.w / 240);
    for (const r of rings) {
      const t = r.age / 900, m = (1 - (1 - t) ** 3) * (r.strong ? 96 : 52) * reach, a = 1 - t;
      const x = cr.x - m, y = cr.y - m * 0.28, w = cr.w + m * 2, h = cr.h + m * 0.56; // 上下少推一點，框線不壓到歌名
      ctx.lineWidth = r.strong ? 2.5 : 1.2;
      ctx.strokeStyle = `rgba(${CYAN},${(a * (r.strong ? 0.8 : 0.45)).toFixed(3)})`;
      ctx.strokeRect(x, y, w, h);
      if (r.strong) { ctx.strokeStyle = `rgba(${PINK},${(a * 0.5).toFixed(3)})`; ctx.strokeRect(x - 5, y, w, h); }
    }
  }
  // 貼邊聲紋：四邊一圈短柱，音量決定底、拍點推長；跟著封面一起放大
  function edgeBars(k) {
    const s = 1 + env * 0.05, w = cr.w * s, h = cr.h * s, x = cr.x - (w - cr.w) / 2, y = cr.y - (h - cr.h) / 2;
    const n = cr.w >= 160 ? 22 : 12, step = w / n, max = cr.w * 0.095, gap = 4;
    for (let side = 0; side < 4; side++) for (let i = 0; i < n; i++) {
      const v = seed[side * 24 + i];
      const len = 2 + (k * 0.3 + env * 0.7) * max * (0.3 + 0.7 * Math.abs(Math.sin(phase * 2.2 + v * 9)));
      const p = i * step + step * 0.2, t = step * 0.6;
      ctx.fillStyle = (i + side) % 7 === 0 ? `rgba(${PINK},.8)` : `rgba(${CYAN},.7)`;
      if (side === 0) ctx.fillRect(x + p, y - gap - len, t, len);
      else if (side === 1) ctx.fillRect(x + w + gap, y + p, len, t);
      else if (side === 2) ctx.fillRect(x + p, y + h + gap, t, len);
      else ctx.fillRect(x - gap - len, y + p, len, t);
    }
  }
  function sparks() {
    for (const b of bits) {
      ctx.fillStyle = `rgba(${b.c},${(1 - b.age / 800).toFixed(3)})`;
      ctx.fillRect(b.x, b.y, b.size, b.size);
    }
  }
  function draw(k) {
    ctx.clearRect(0, 0, W, H);
    ctx.globalCompositeOperation = 'lighter';
    if (cr) { echo(); edgeBars(k); sparks(); }
    // 雜訊：短橫線，音量越大越多
    const grains = Math.round(k * 12 + env * 34);
    ctx.fillStyle = `rgba(${WHITE},${(0.1 + env * 0.22).toFixed(2)})`;
    for (let i = 0; i < grains; i++) ctx.fillRect(Math.random() * W, Math.random() * H, rand(6, 70), 1);
    if (env > 0.04) for (const s of slabs) {
      ctx.fillStyle = `rgba(${s.c},${(s.a * env).toFixed(3)})`;
      ctx.fillRect(s.x, s.y, s.w, s.h);
    }
  }
  function frame() {
    raf = requestAnimationFrame(frame);
    const now = performance.now();
    const dt = Math.min(100, now - (lastNow || now));
    lastNow = now;
    if (hitEnd && now > hitEnd) calm();
    else if (restut && now > restut) { restut = 0; tear(power); for (const s of slabs) s.x += rand(-40, 40); }
    let k = 0;
    if (data) {
      const t = audio.currentTime;
      k = (data.level[Math.floor(t * data.fps)] || 0) / 255;
      setLevel(k);
      if (t < prevT || t - prevT > 1) { // 拖進度、換頁回來：重新對位置
        next = data.beats.findIndex((b) => b[0] >= t);
        if (next < 0) next = data.beats.length;
      }
      prevT = t;
      while (next < data.beats.length && data.beats[next][0] <= t) {
        const p = data.beats[next++][1];
        if (t - data.beats[next - 1][0] > 0.25) continue; // 落後太多的不補打
        if (now - lastPulse >= PULSE_GAP) pulse(p, now);
        if (p >= STRONG && now - lastHit >= GAP_MS) hit(p, now);
      }
    }
    env *= Math.exp(-dt / DECAY);
    kSm += (k - kSm) * Math.min(1, dt / 90);
    phase += dt * (0.004 + kSm * 0.012);
    for (const r of rings) r.age += dt;
    rings = rings.filter((r) => r.age < 900);
    for (const b of bits) { b.age += dt; b.x += b.vx * dt; b.y += b.vy * dt; }
    bits = bits.filter((b) => b.age < 800);
    coverFx();
    draw(kSm);
  }
  function run() {
    const on = playing && !document.hidden;
    root.classList.toggle('fx-on', on);
    if (on && !raf) { lastNow = 0; measure(); raf = requestAnimationFrame(frame); }
    if (!on && raf) { cancelAnimationFrame(raf); raf = 0; env = 0; rings = []; bits = []; calm(); setLevel(0); coverFx(); ctx.clearRect(0, 0, W, H); }
  }
  document.addEventListener('visibilitychange', run);

  return {
    track(t, el) {
      id = t.id; data = null; next = 0; prevT = Infinity; env = 0; rings = []; bits = []; calm(); setLevel(0);
      if (cover && cover !== el) ro.unobserve(cover);
      cover = el;
      ro.observe(cover);
      if (t.coverId) cover.innerHTML = `<i class="ghost g1"></i><i class="ghost g2"></i>${'<i class="tear"></i>'.repeat(5)}`;
      ghosts = [...cover.querySelectorAll('.ghost')];
      tears = [...cover.querySelectorAll('.tear')];
      coverFx();
      measure();
      load(t.id).then((d) => { if (id === t.id) data = d; }).catch(() => {}); // 家裡算不出來：只剩掃描帶和矮矮的聲紋
    },
    state(on) { playing = on; run(); },
    destroy() { playing = false; run(); ro.disconnect(); document.removeEventListener('visibilitychange', run); },
    get debug() { return { env, k: kSm, slabs: slabs.length, rings: rings.length, bits: bits.length, hit: !!hitEnd, beats: data ? data.beats.length : -1, next }; },
  };
}
