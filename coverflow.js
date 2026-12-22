// 唱片牆：中間那枚朝前、往前推；兩邊斜 64° 疊在後面、越遠越暗；選中那枚四角有括號、停下來時掃過一道光；地上有淡倒影。
// 外觀照掌機 scr_wall.c／scr_books.c；動作是跟著手指連續滑的：拖多少動多少，甩出去會滑行，再吸到最近的一枚。
// 點兩邊那枚＝轉過去，點中間那枚＝打開。頭尾相接（枚數夠多才接）。
import { sfx } from './sfx.js?v=2612230031';
import { covers } from './covers.js?v=2612230031';
import { mod, clamp } from './ui.js?v=2612230031';

const ROT = 64;       // 1.117 rad
const SIDE = 7;       // 兩邊各畫幾枚
const TAP = 8;        // 移動不到這麼多算點
const GLIDE = 0.2;    // 甩出去滑多遠（秒）

/**
 * @param {HTMLElement} stage 放牆的格子（要有高度）
 * @param {object} o
 *   count            幾枚
 *   html(i)          第 i 枚的封面內容
 *   cls(i)           第 i 枚 .g-cv 的額外 class（可省）
 *   square           封面都是正方形（唱片）；不給就等圖讀到後用真的比例
 *   aspect           圖還沒讀到時先用的寬高比
 *   fill, max, cy    封面高度佔舞台幾成、最高幾 px、中心在舞台的多高（0..1）
 *   start            一開始選哪枚
 *   loop             頭尾相接（預設要；少於 5 枚一律不接）
 *   single           一次手勢最多翻一枚（播放頁換歌用，免得一撥跳過兩首）
 *   onChange(i)      經過的那枚換了（滑的途中每過一枚叫一次）
 *   onPick(i)        手一放開（或點了旁邊那枚）就決定了要去哪一枚，還沒滑到（可省）
 *   onSettle(i, by)  停下來了（by＝使用者自己滑的）
 *   onOpen(i)        點了中間那枚
 *   onHold(i)        長按中間那枚（可省）
 *   onDown()         往下拉（可省）
 *   onMove(d)        這一格移動了幾枚（給背景粒子跟著動，可省）
 *   pos              位置條要放的元素（可省；12 枚以下不放）
 */
export function coverflow(stage, o) {
  stage.classList.add('cf');
  stage.innerHTML = '<div class="cf-floor"></div>';
  const floor = stage.firstChild;
  const cards = new Map(); // 位置（頭尾相接時會超出 0..n-1）→ 那枚
  const asp = new Map();
  let n = o.count, loop = false, side = SIDE;
  let pos = 0, vel = 0, target = null, omega = 14, byUser = false;
  let sel = 0, G = null, raf = 0, last = 0, drag = null, dead = false;

  const item = (k) => (loop ? mod(k, n) : k);
  const inside = (k) => loop || (k >= 0 && k < n);
  const aOf = (k) => clamp(asp.get(item(k)) || (o.square ? 1 : o.aspect || 0.68), 0.5, 1.6);
  // 寬的封面（GBA 橫幅）在窄螢幕上限寬，高度跟著縮，比例不變
  const wOf = (k) => Math.min(G.ch * aOf(k), G.wide);

  function setup(count, start) {
    n = count;
    loop = o.loop !== false && n >= 5;
    side = loop ? Math.min(SIDE, Math.floor((n - 1) / 2)) : SIDE;
    pos = sel = clamp(start || 0, 0, Math.max(0, n - 1));
    vel = 0; target = null;
    for (const c of cards.values()) c.el.remove();
    cards.clear();
  }
  function measure() {
    const W = stage.clientWidth, H = stage.clientHeight;
    if (!W || !H) return;
    const wide = Math.min(W * 0.71, 420), a0 = o.square ? 1 : o.aspect || 0.68; // 兩邊至少各露出一截鄰居
    const ch = Math.max(96, Math.min(H * (o.fill || 0.74), o.max || 270, o.square ? wide : Infinity));
    const k = ch / 180, cy = H * (o.cy || 0.47);
    // 全部站在同一條地平線上：照預定的形狀把那一排擺在舞台中間
    const base = cy + Math.min(ch, wide / a0) / 2;
    G = { W, H, ch, k, wide, cy, base, step: Math.max(16, Math.min(44 * k, W * 0.068)), gap: 9.6 * k, unit: clamp(W * 0.18, 56, 104) };
    stage.style.perspective = `${720 * k}px`;
    stage.style.perspectiveOrigin = `50% ${cy}px`;
    floor.style.top = `${base + 8 * k}px`;
    for (const [i, c] of cards) size(c, i);
  }
  function size(c, k) {
    const w = wOf(k), h = w / aOf(k);
    c.w = w;
    Object.assign(c.el.style, { width: `${w}px`, height: `${h}px`, marginLeft: `${-w / 2}px`, top: `${G.base - h}px` });
  }
  function make(k) {
    const i = item(k);
    const el = document.createElement('button');
    el.type = 'button';
    el.className = 'cf-card';
    el.dataset.k = k;
    el.innerHTML = `<span class="g-cv ${o.cls ? o.cls(i) : ''}">${o.html(i)}<i class="cf-dim"></i><i class="cf-sw"></i></span><i class="cf-br"></i>`;
    const c = { el, dim: el.querySelector('.cf-dim'), sw: el.querySelector('.cf-sw'), w: 0, z: -1, on: null };
    const img = !o.square && el.querySelector('img');
    if (img) {
      const fit = () => { if (img.naturalWidth) { asp.set(i, img.naturalWidth / img.naturalHeight); if (G) { size(c, k); wake(); } } };
      img.addEventListener('load', fit, { once: true });
    }
    covers.fill(el);
    size(c, k);
    stage.appendChild(el);
    cards.set(k, c);
    return c;
  }

  // 照目前的位置（可以停在兩枚中間）擺好每一枚
  function paint() {
    if (!G || !n) return;
    const c0 = Math.round(pos), lo = c0 - side - 1, hi = c0 + side + 1;
    for (const [k, c] of cards) if (k < lo || k > hi) { c.el.remove(); cards.delete(k); }
    for (let d = 0; d <= side + 1; d++) for (const k of d ? [c0 - d, c0 + d] : [c0]) if (inside(k) && !cards.has(k)) make(k); // 從中間往兩邊擺：封面也照這個順序去拿
    const f0 = Math.floor(pos), fr = pos - f0;
    const mid = wOf(f0) * (1 - fr) + wOf(f0 + 1) * fr; // 中間那枚佔多寬（滑到一半時取兩枚之間）
    for (const [k, c] of cards) {
      const d = k - pos, a = Math.abs(d), sg = d < 0 ? -1 : 1;
      const t = Math.min(1, a), e = t * t * (3 - 2 * t), far = Math.max(0, a - 1);
      // 疊的間距：掌機是 44；手機窄，照「中間那枚旁邊還剩多少空」壓縮，至少露出 14px 的書背
      const first = mid / 2 + G.gap + c.w * 0.22;
      const step = Math.max(14, Math.min(G.step, (G.W / 2 - first - c.w * 0.22) / 3));
      const x = sg * (first * t + far * step);
      const z = (36 - 114 * e - far * 8) * G.k;
      c.el.style.transform = `translate3d(${x.toFixed(2)}px,${(-4 * G.k * (1 - e)).toFixed(2)}px,${z.toFixed(2)}px) rotateY(${(-sg * ROT * e).toFixed(2)}deg)`;
      const zi = 100 - Math.round(a * 2);
      if (zi !== c.z) { c.z = zi; c.el.style.zIndex = zi; }
      c.dim.style.opacity = (a < 1 ? 0.35 * e : Math.min(0.68, 0.26 + a * 0.09)).toFixed(3);
      const op = clamp(side + 0.6 - a, 0, 1);
      c.el.style.opacity = op < 1 ? op.toFixed(2) : '';
      c.el.style.visibility = op <= 0 ? 'hidden' : '';
      const on = a < 0.5;
      if (on !== c.on) { c.on = on; c.el.classList.toggle('on', on); }
    }
    paintPos();
  }

  // ---- 動起來：拖的時候照手指，放開後用彈簧滑到定點
  function wake() { if (!raf && !dead) { last = performance.now(); raf = requestAnimationFrame(tick); } }
  function tick(now) {
    raf = 0;
    if (dead) return;
    const dt = Math.min(0.034, (now - last) / 1000);
    last = now;
    const was = pos;
    if (!drag && target != null) {
      const A = pos - target, B = vel + omega * A, k = Math.exp(-omega * dt);
      pos = target + (A + B * dt) * k;
      vel = (B - omega * (A + B * dt)) * k;
      if (Math.abs(pos - target) < 0.003 && Math.abs(vel) < 0.04) { pos = target; vel = 0; target = null; }
    } else if (drag) pos = drag.pos;
    paint();
    if (pos !== was) o.onMove?.(pos - was);
    cross();
    if (!drag && target == null) { settle(); return; }
    raf = requestAnimationFrame(tick);
  }
  let clicked = 0;
  function cross() {
    const k = clamp(Math.round(pos), loop ? -Infinity : 0, loop ? Infinity : n - 1);
    if (item(k) === sel) return;
    sel = item(k);
    if (byUser && performance.now() - clicked > 45) { clicked = performance.now(); sfx.move(); }
    o.onChange?.(sel);
  }
  function settle() {
    if (loop && (pos < 0 || pos >= n)) { // 繞了幾圈就把座標收回來
      const shift = pos - mod(pos, n);
      const old = [...cards];
      cards.clear();
      for (const [k, c] of old) { c.el.dataset.k = k - shift; cards.set(k - shift, c); }
      pos -= shift;
    }
    sweep();
    const by = byUser;
    byUser = false;
    o.onSettle?.(sel, by);
  }
  function aim(k, w = null) {
    target = loop ? k : clamp(k, 0, n - 1);
    omega = w || clamp(17 - Math.abs(target - pos) * 1.5, 7.5, 16);
    wake();
  }
  function sweep() {
    cards.get(Math.round(pos))?.sw.animate([{ transform: 'translateX(-120%) skewX(-18deg)', opacity: 0.9 }, { transform: 'translateX(260%) skewX(-18deg)', opacity: 0 }],
      { duration: 380, easing: 'cubic-bezier(.2,.7,.3,1)', fill: 'backwards' });
  }

  // ---- 位置條（拖得動）
  let bar = null;
  function paintPos() {
    if (!bar || bar.matches(':active')) return;
    const p = loop ? mod(pos, n) : clamp(pos, 0, n - 1);
    bar.value = p;
    bar.style.setProperty('--p', `${n > 1 ? clamp((p / (n - 1)) * 100, 0, 100) : 0}%`);
  }
  function mountPos() {
    if (!o.pos) return;
    o.pos.innerHTML = '';
    bar = null;
    if (n <= 12) return;
    o.pos.innerHTML = `<input class="range" type="range" min="0" max="${n - 1}" step="any" value="${sel}" aria-label="位置">`;
    bar = o.pos.firstChild;
    bar.addEventListener('input', () => { byUser = true; bar.style.setProperty('--p', `${(bar.value / (n - 1)) * 100}%`); vel = 0; aim(+bar.value, 26); });
    bar.addEventListener('change', () => { byUser = true; aim(Math.round(+bar.value)); });
  }

  // ---- 拖曳、甩、點、長按
  stage.addEventListener('pointerdown', (e) => {
    if (e.button || drag || !n) return;
    const moving = target != null;
    drag = { id: e.pointerId, x: e.clientX, y: e.clientY, p0: pos, pos, moved: false, moving, hist: [[e.timeStamp, e.clientX]], card: e.target.closest?.('.cf-card') };
    vel = 0;
    if (o.onHold && !moving) drag.hold = setTimeout(() => { if (drag && !drag.moved && drag.card && +drag.card.dataset.k === Math.round(pos)) { drag = null; o.onHold(sel); } }, 480);
  });
  stage.addEventListener('pointermove', (e) => {
    if (!drag || e.pointerId !== drag.id) return;
    const dx = e.clientX - drag.x, dy = e.clientY - drag.y;
    if (!drag.moved) {
      if (Math.hypot(dx, dy) < TAP) return;
      drag.moved = true;
      clearTimeout(drag.hold);
      drag.down = !!o.onDown && dy > Math.abs(dx) * 1.3;
      drag.x = e.clientX; // 從這裡開始算，不會一跳
      byUser = true;
      try { stage.setPointerCapture(e.pointerId); } catch { /* 舊瀏覽器 */ }
      return;
    }
    if (drag.down) return;
    drag.hist.push([e.timeStamp, e.clientX]);
    while (drag.hist.length > 2 && e.timeStamp - drag.hist[0][0] > 90) drag.hist.shift();
    let p = drag.p0 - (e.clientX - drag.x) / G.unit;
    if (o.single) { const m = Math.round(drag.p0); if (Math.abs(p - m) > 1) p = m + Math.sign(p - m) * (1 + (Math.abs(p - m) - 1) * 0.2); }
    if (!loop) { if (p < 0) p *= 0.35; else if (p > n - 1) p = n - 1 + (p - n + 1) * 0.35; } // 到底了拉不太動
    drag.pos = p;
    wake();
  });
  const end = (e, cancelled) => {
    if (!drag || e.pointerId !== drag.id) return;
    const d = drag;
    drag = null;
    clearTimeout(d.hold);
    if (d.down) { if (!cancelled && e.clientY - d.y > 70) o.onDown(); aim(Math.round(pos)); return; }
    if (!d.moved) {
      if (d.moving) { aim(Math.round(pos)); return; } // 滑到一半按住＝煞車
      if (cancelled || !d.card) return;
      const k = +d.card.dataset.k;
      byUser = true;
      if (k === Math.round(pos)) o.onOpen?.(sel); else { sfx.move(); aim(k); o.onPick?.(item(target)); }
      return;
    }
    const [t0, x0] = d.hist[0], [t1, x1] = d.hist[d.hist.length - 1];
    vel = e.timeStamp - t1 > 80 ? 0 : -((x1 - x0) / Math.max(8, t1 - t0)) * 1000 / G.unit; // 枚／秒
    let k = Math.round(pos + vel * GLIDE);
    if (Math.abs(vel) > 2 && k === Math.round(d.p0)) k += Math.sign(vel); // 輕輕一撥也要換一枚
    if (o.single) k = clamp(k, Math.round(d.p0) - 1, Math.round(d.p0) + 1);
    aim(k);
    if (!cancelled) o.onPick?.(item(target));
  };
  stage.addEventListener('pointerup', (e) => end(e, false));
  stage.addEventListener('pointercancel', (e) => end(e, true));
  stage.addEventListener('contextmenu', (e) => e.preventDefault());

  const ro = new ResizeObserver(() => { measure(); paint(); });
  setup(o.count, o.start);
  measure();
  mountPos();
  paint();
  ro.observe(stage);
  requestAnimationFrame(() => { if (!dead) sweep(); });

  return {
    get sel() { return sel; },
    // 那一排腳下的高度（畫面座標）：背景粒子的地面鋪在這裡
    get ground() { return stage.getBoundingClientRect().top + (G ? G.base : 0); },
    get busy() { return !!drag || target != null; },
    // 轉到第 i 枚（頭尾相接時走近的那邊）
    go(i, { instant = false, user = false } = {}) {
      i = clamp(i, 0, n - 1);
      byUser = user;
      if (instant) { pos = i; vel = 0; target = null; paint(); cross(); settle(); return; }
      let k = i;
      if (loop) { k = Math.round(pos) + mod(i - Math.round(pos), n); if (k - pos > n / 2) k -= n; }
      aim(k);
    },
    step(d) { byUser = true; aim(Math.round(target ?? pos) + d); },
    // 清單換了（隨機重排、多了幾首）
    reset(count, start) { setup(count, start); mountPos(); measure(); paint(); },
    card: () => cards.get(Math.round(pos))?.el || null,
    each(fn) { for (const [k, c] of cards) fn(c.el, item(k)); },
    destroy() { dead = true; cancelAnimationFrame(raf); ro.disconnect(); stage.innerHTML = ''; cards.clear(); if (o.pos) o.pos.innerHTML = ''; },
  };
}
