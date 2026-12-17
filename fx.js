// 播放頁的全息干擾：照家裡算好的節拍資料擾動（server/beats.py）。不碰 <audio> 的聲音路徑。
// 第二版：每一拍都有反應（封面彈一下、聲波竄高、干擾塊閃過），重拍再加撕裂、紅青分色和文字錯位。
// 畫在一張疊在最上面的 canvas（聲波、雜訊、干擾塊）＋封面自己的 transform；文字只在重拍那 160ms 動。
import { vault } from './vault.js?v=2612180017';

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
  let W = 0, H = 0, cover = null, cr = null, ghosts = [], tears = [], slabs = [];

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
  }
  function hit(p, now) {
    lastHit = now;
    hitEnd = now + HIT_MS;
    restut = now + HIT_MS / 2;
    root.style.setProperty('--dx', `${(1 + p * 2).toFixed(1)}px`);
    tear(p);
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
  function draw(k) {
    ctx.clearRect(0, 0, W, H);
    ctx.globalCompositeOperation = 'lighter';
    // 聲波：從封面兩側竄出去，音量決定高度，拍點再推一把；封面太小（控制器模式）就不畫
    if (cr && cr.w >= 130) {
      const cy = cr.y + cr.h / 2, amp = 3 + k * 24 + env * 34, x0 = cr.x - 3, x1 = cr.x + cr.w + 3;
      ctx.lineWidth = 1.5;
      for (const [color, off] of [[`rgba(${PINK},.55)`, -1.5 - env * 5], [`rgba(${CYAN},.85)`, 0]]) {
        ctx.strokeStyle = color;
        ctx.beginPath();
        let pen = false;
        for (let x = 0; x <= W; x += 3) {
          if (x > x0 && x < x1) { pen = false; continue; }
          const edge = Math.min(1, Math.min(x, W - x) / 36, Math.min(Math.abs(x - x0), Math.abs(x - x1)) / 14 + 0.25);
          const y = cy + off + amp * edge * (0.5 * Math.sin(x * 0.05 + phase) + 0.3 * Math.sin(x * 0.13 - phase * 1.7) + (Math.random() - 0.5) * (0.3 + env * 1.1));
          if (pen) ctx.lineTo(x, y); else { ctx.moveTo(x, y); pen = true; }
        }
        ctx.stroke();
      }
    }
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
    coverFx();
    draw(kSm);
  }
  function run() {
    const on = playing && !document.hidden;
    root.classList.toggle('fx-on', on);
    if (on && !raf) { lastNow = 0; measure(); raf = requestAnimationFrame(frame); }
    if (!on && raf) { cancelAnimationFrame(raf); raf = 0; env = 0; calm(); setLevel(0); coverFx(); ctx.clearRect(0, 0, W, H); }
  }
  document.addEventListener('visibilitychange', run);

  return {
    track(t, el) {
      id = t.id; data = null; next = 0; prevT = Infinity; env = 0; calm(); setLevel(0);
      if (cover && cover !== el) ro.unobserve(cover);
      cover = el;
      ro.observe(cover);
      if (t.coverId) cover.innerHTML = `<i class="ghost g1"></i><i class="ghost g2"></i>${'<i class="tear"></i>'.repeat(5)}`;
      ghosts = [...cover.querySelectorAll('.ghost')];
      tears = [...cover.querySelectorAll('.tear')];
      coverFx();
      measure();
      load(t.id).then((d) => { if (id === t.id) data = d; }).catch(() => {}); // 家裡算不出來：只剩掃描帶和平的聲波
    },
    state(on) { playing = on; run(); },
    destroy() { playing = false; run(); ro.disconnect(); document.removeEventListener('visibilitychange', run); },
    get debug() { return { env, k: kSm, slabs: slabs.length, hit: !!hitEnd, beats: data ? data.beats.length : -1, next }; },
  };
}
