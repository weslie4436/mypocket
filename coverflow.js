// 唱片式封面牆（照掌機 scr_wall.c／scr_books.c 的排法）：
// 中間那枚朝前、往前推；兩邊各最多 7 枚，斜 64° 疊在後面、越遠越暗；選中那枚四角有括號、選到時掃過一道光；地上有淡倒影。
// 手機上：左右拖曳一枚一枚翻（拖多遠翻幾枚，甩一下會多翻幾枚）；點兩邊那枚跳過去，點中間那枚＝打開。
// 掌機螢幕寬 640、封面高 170–180；手機窄很多，所以兩側間距照寬度壓縮，角度、深度、亮度照搬。
import { sfx } from './sfx.js?v=2612161934';

const ROT = 64;           // 1.117 rad
const SIDE = 7;           // 兩邊各畫幾枚
const KEEP = SIDE + 3;    // DOM 留多少（多的拆掉）

/**
 * @param {HTMLElement} stage 放牆的格子（要有高度）
 * @param {object} o
 *   count            幾枚
 *   html(i)          第 i 枚的封面內容（img 或文字卡）
 *   cls(i)           第 i 枚 .g-cv 的額外 class（可省）
 *   aspect           封面寬高比預設值（圖讀到後改用真的）
 *   start            一開始選哪枚
 *   onChange(i)      選中的換了
 *   onOpen(i)        點了中間那枚
 *   pos              位置條要放的元素（可省）：拖得動的位置條＋「05 / 08」
 */
export function coverflow(stage, o) {
  stage.classList.add('cf');
  stage.innerHTML = '<div class="cf-floor"></div>';
  const floor = stage.firstChild;
  const cards = new Map();   // i → element
  const asp = new Map();
  let sel = Math.max(0, Math.min(o.count - 1, o.start || 0));
  let G = null;              // 目前的尺寸

  function geom() {
    const W = stage.clientWidth, H = stage.clientHeight;
    const ch = Math.max(120, Math.min(H * 0.74, 270));
    const k = ch / 180;
    return { W, H, ch, k, cy: H * 0.47, step: Math.max(16, Math.min(44 * k, W * 0.068)), gap: 16 * k * 0.6, persp: 720 * k };
  }
  const aspOf = (i) => asp.get(i) || o.aspect || 0.68;
  const aOf = (i) => Math.min(1.6, Math.max(0.5, aspOf(i)));
  // 寬的封面（GBA 橫幅）在窄螢幕上限寬，高度跟著縮，比例不變
  const wOf = (i) => Math.min(G.ch * aOf(i), G.W * 0.54);
  const hOf = (i) => wOf(i) / aOf(i);

  function pose(i, s) {
    const d = i - s, a = Math.abs(d), sg = d > 0 ? 1 : -1;
    if (a > SIDE - 1) return { x: sg * (G.W * 0.5 + wOf(i)), y: 0, z: 0, r: -sg * ROT, dim: 1, z_: 0 };
    if (d === 0) return { x: 0, y: -4 * G.k, z: 36 * G.k, r: 0, dim: 0, z_: 100 };
    // 疊的間距：掌機是 44；手機窄，照「中間那枚旁邊還剩多少空」壓縮，至少露出 14px 的書背
    const first = wOf(s) / 2 + G.gap + wOf(i) * 0.22;
    const step = Math.max(14, Math.min(G.step, (G.W / 2 - first - wOf(i) * 0.22) / 3));
    const x = sg * (first + (a - 1) * step);
    const br = Math.max(0.32, 0.74 - a * 0.09);
    return { x, y: 0, z: (-70 - a * 8) * G.k, r: -sg * ROT, dim: 1 - br, z_: 100 - a };
  }

  function make(i) {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'g-card cf-card';
    b.dataset.i = i;
    b.innerHTML = `<span class="g-cv ${o.cls ? o.cls(i) : ''}">${o.html(i)}<i class="cf-dim"></i><i class="cf-sw"></i></span><i class="cf-br"></i>`;
    const img = b.querySelector('img');
    if (img) {
      const fit = () => { if (img.naturalWidth) { asp.set(i, img.naturalWidth / img.naturalHeight); place(b, i, sel, true); } };
      if (img.complete) fit(); else img.addEventListener('load', fit, { once: true });
    }
    stage.appendChild(b);
    cards.set(i, b);
    return b;
  }
  function place(el, i, s, instant) {
    const p = pose(i, s);
    const w = wOf(i), h = hOf(i);
    if (instant) el.style.transition = 'none';
    el.style.width = `${w}px`;
    el.style.height = `${h}px`;
    el.style.marginLeft = `${-w / 2}px`;
    el.style.top = `${G.cy + G.ch / 2 - h}px`;
    el.style.zIndex = p.z_;
    el.style.transform = `translate3d(${p.x}px, ${p.y}px, ${p.z}px) rotateY(${p.r}deg)`;
    el.style.setProperty('--dim', p.dim);
    el.style.visibility = Math.abs(i - s) > SIDE - 1 ? 'hidden' : '';
    el.classList.toggle('on', i === s);
    if (instant) { void el.offsetWidth; el.style.transition = ''; }
  }

  function layout(prev, instant) {
    G = geom();
    stage.style.perspective = `${G.persp}px`;
    stage.style.perspectiveOrigin = `50% ${G.cy}px`;
    floor.style.top = `${G.cy + G.ch / 2 + 8 * G.k}px`;
    // 新出現的先放在「上一個選中」時的位置（畫面外），再滑進來
    for (let i = Math.max(0, sel - KEEP); i <= Math.min(o.count - 1, sel + KEEP); i++) {
      if (!cards.has(i)) place(make(i), i, prev ?? sel, true);
    }
    for (const [i, el] of cards) {
      if (Math.abs(i - sel) > KEEP) { el.remove(); cards.delete(i); continue; }
      place(el, i, sel, instant);
    }
    paintPos();
  }

  function sweep() {
    const el = cards.get(sel)?.querySelector('.cf-sw');
    el?.animate([{ transform: 'translateX(-120%) skewX(-18deg)', opacity: 0.9 }, { transform: 'translateX(260%) skewX(-18deg)', opacity: 0 }],
      { duration: 380, delay: 60, easing: 'cubic-bezier(.2,.7,.3,1)', fill: 'backwards' });
  }

  function go(i, { silent = false, instant = false } = {}) {
    i = Math.max(0, Math.min(o.count - 1, i));
    if (i === sel && !instant) return;
    const prev = sel;
    sel = i;
    if (!silent) sfx.move();
    layout(prev, instant);
    sweep();
    o.onChange?.(sel);
  }

  // ---- 位置條（拖得動）
  let posIn, posTx;
  if (o.pos) {
    o.pos.innerHTML = `<input class="range cf-range" type="range" min="0" max="${Math.max(0, o.count - 1)}" step="1" aria-label="位置"><span class="g-count"></span>`;
    posIn = o.pos.querySelector('input');
    posTx = o.pos.querySelector('span');
    posIn.addEventListener('input', () => go(+posIn.value, { silent: Math.abs(+posIn.value - sel) > 1 }));
  }
  function paintPos() {
    if (!posIn) return;
    posIn.value = sel;
    posIn.style.setProperty('--p', `${o.count > 1 ? (sel / (o.count - 1)) * 100 : 0}%`);
    const pad = String(o.count).length < 2 ? 2 : String(o.count).length;
    posTx.textContent = `${String(sel + 1).padStart(pad, '0')} / ${String(o.count).padStart(2, '0')}`;
  }

  // ---- 拖曳、甩、點
  let drag = null;
  stage.addEventListener('pointerdown', (e) => {
    if (e.button) return;
    drag = { id: e.pointerId, x0: e.clientX, s0: sel, moved: false, hist: [[e.timeStamp, e.clientX]] };
  });
  stage.addEventListener('pointermove', (e) => {
    if (!drag || e.pointerId !== drag.id) return;
    const dx = e.clientX - drag.x0;
    if (!drag.moved && Math.abs(dx) > 8) { drag.moved = true; try { stage.setPointerCapture(e.pointerId); } catch {} }
    drag.hist.push([e.timeStamp, e.clientX]);
    if (drag.hist.length > 6) drag.hist.shift();
    if (drag.moved) go(drag.s0 - Math.round(dx / Math.max(G.step * 1.4, 34)));
  });
  const end = (e) => {
    if (!drag || e.pointerId !== drag.id) return;
    const d = drag;
    drag = null;
    if (!d.moved) {
      const c = e.target.closest?.('.cf-card');
      if (!c) return;
      const i = +c.dataset.i;
      if (i === sel) o.onOpen?.(sel); else go(i);
      return;
    }
    const [t0, x0] = d.hist[0];
    const v = (e.clientX - x0) / Math.max(1, e.timeStamp - t0);   // px/ms
    if (Math.abs(v) > 0.5) go(sel - Math.round(Math.sign(v) * Math.min(24, (Math.abs(v) - 0.3) * 9)));
  };
  stage.addEventListener('pointerup', end);
  stage.addEventListener('pointercancel', (e) => { if (drag && e.pointerId === drag.id) drag = null; });
  stage.addEventListener('click', (e) => e.preventDefault());

  const ro = new ResizeObserver(() => layout(sel, true));
  ro.observe(stage);
  layout(sel, true);
  requestAnimationFrame(sweep);

  return {
    get sel() { return sel; },
    go,
    card: (i = sel) => cards.get(i),
    destroy() { ro.disconnect(); stage.innerHTML = ''; cards.clear(); },
  };
}
