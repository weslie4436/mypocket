// 遊戲頁下半部的控制器。
//   單手（左手／右手）：整片都是觸控區，手指落在哪裡哪裡就是方向的中心；其餘的鍵排在拇指掃得到的一道弧上。
//   兩手：十字鍵、A／B、L／R、SELECT／START 的老排法，按鍵圖用原本那一套。
//   鍵盤（電腦）：遊戲畫面放到最大，下面只留一條說明。鍵盤和手把是模擬器內建的對應。
// 手勢怎麼變成按鍵在 one_hand.js，每款遊戲放哪些鍵在 gba_keys.js；這裡只管排位置和畫面回饋。
import { createOneHand, createKeys, createCross } from './one_hand.js?v=2612230933';
import { KEYS } from './gba_keys.js?v=2612230933';

const SIZE = { s: 58, m: 66, l: 76 }, SCALE = { s: 0.88, m: 1, l: 1.1 };
const POPS = 6; // 每個動作的名字只在前幾次跳出來，學會了就不吵

// out(鍵, 按下)：送進遊戲。tap('menu' | 'ff')：選單、快轉。sound(種類)：按鍵音。traced(弧)：用拇指畫好一道弧
// stale()：放開那一下沒送到、靠保險收掉的時候叫（記下來查原因）
export function createPad({ host, out, tap, sound, traced, stale = () => {} }) {
  host.innerHTML = `<div class="one"><div class="pad"><div class="ring home"><i class="up"></i><i class="down"></i><i class="left"></i><i class="right"></i><b></b></div></div>
      <svg class="rail" aria-hidden="true"><polyline></polyline></svg><dl class="legend"></dl><div class="arc"></div></div>
    <div class="classic" hidden></div><div class="keys" hidden></div>
    <div class="trace" hidden><p></p><svg aria-hidden="true"><polyline></polyline></svg><button class="btn" type="button">取消</button></div><i class="sab"></i>`;
  const q = (s) => host.querySelector(s);
  const pad = q('.pad'), ring = q('.ring'), knob = q('.ring b'), arcs = q('.arc'), classic = q('.classic'), board = q('.keys'), legend = q('.legend'), trace = q('.trace'), rail = q('.rail polyline');
  let V = { mode: 'left', size: 'm', arcs: {}, game: null }, speed = 1;
  let rest = { x: 0, y: 0 }, homeT = 0, ringK = 1, seen = {}, cross = null, small = null;

  // ---------------------------------------------- 手指落下、拖、放開時畫面的樣子
  const place = (x, y) => { ring.style.transform = `translate(${x}px, ${y}px) scale(${ringK})`; };
  function goHome() { ring.classList.add('home'); ring.classList.remove('live'); knob.style.transform = ''; place(rest.x, rest.y); }
  function pop(text, x, y) {
    if (!text || (seen[text] = (seen[text] || 0) + 1) > POPS) return;
    const b = document.createElement('span');
    b.className = 'pop';
    b.textContent = text;
    b.style.left = `${Math.max(46, Math.min(host.clientWidth - 46, x))}px`;
    b.style.top = `${Math.max(20, y - 74)}px`; // 放在拇指上方，才不會被手指蓋住
    pad.appendChild(b);
    setTimeout(() => b.remove(), 500);
  }
  function ripple(x, y) {
    const b = document.createElement('i');
    b.className = 'rip';
    b.style.left = `${x}px`; b.style.top = `${y}px`;
    pad.appendChild(b);
    setTimeout(() => b.remove(), 320);
  }
  const word = (k) => { const r = V.game?.legend.find(([a]) => a === k); return r && (r[2] || KEYS[r[1]]).split(/[，、]/)[0]; };
  function fx(e) {
    if (e.t === 'touch') { clearTimeout(homeT); ring.classList.remove('home'); ring.classList.add('live'); place(e.x, e.y); knob.style.transform = ''; }
    else if (e.t === 'move') {
      place(e.ox, e.oy);
      const dx = e.x - e.ox, dy = e.y - e.oy, d = Math.hypot(dx, dy) || 1, r = Math.min(34, d);
      knob.style.transform = `translate(${(dx / d) * r}px, ${(dy / d) * r}px)`;
    } else if (e.t === 'dir') {
      for (const i of ring.children) if (i.tagName === 'I') i.classList.toggle('on', e.dirs.includes(i.className.split(' ')[0]));
      if (one.profile.move === 'step' && e.dirs.length) sound('step');
    } else if (e.t === 'lock') {
      ring.classList.toggle('lock', e.on);
      if (e.on) { sound('lock'); pop('自動跑', rest.x, rest.y); } else if (!ring.classList.contains('live')) goHome();
    } else if (e.t === 'act') {
      sound('key');
      if (one.profile.move === 'none') ripple(e.x, e.y);
      else if (e.kind === 'flick') pop(e.k === one.profile.flick?.up ? word('往上甩') : one.profile.flick?.any ? word('快滑') : word('橫甩'), e.x, e.y);
      else if (e.kind === 'hold') pop(word('按住'), e.x, e.y);
    } else if (e.t === 'end') { homeT = setTimeout(goHome, 420); ring.classList.remove('live'); knob.style.transform = ''; }
  }
  const one = createOneHand({ pad, out, fx });
  const keysOne = createKeys({ root: arcs, press: one.press, release: one.release, fx: (e) => sound(e.t === 'keylock' ? 'lock' : 'key') });
  const keysTwo = createKeys({ root: classic, press: one.press, release: one.release, fx: () => sound('key') });

  // ---------------------------------------------- 弧線
  // 座標一律從「握著的那一側」和「最下緣」算起，左右手共用同一套。沒畫過就以螢幕角落（拇指根部）為圓心
  function plan(w, h, size, n) {
    const c = V.arcs[V.mode] || { a: 10, b: 10, r: Math.min(w * 0.8, h * 0.82, 326), t0: 0, t1: 1.57 };
    const at = (t) => [c.a + c.r * Math.cos(t), c.b + c.r * Math.sin(t)];
    const fits = (t) => { const [u, v] = at(t); return t > -0.5 && t < 1.65 && u > size / 2 + 14 && u < w - size / 2 - 10 && v > size / 2 + 20 && v < h - size / 2 - 8; };
    const mid = (c.t0 + c.t1) / 2, need = (n - 1) * 2 * Math.asin(Math.min(1, (size + 8) / 2 / c.r)), half = Math.max(need, c.t1 - c.t0) / 2;
    let lo = mid, hi = mid;
    while (lo > mid - half && fits(lo - 0.01)) lo -= 0.01;
    while (hi < mid + half && fits(hi + 0.01)) hi += 0.01;
    while (hi - lo < need && fits(hi + 0.01)) hi += 0.01; // 一頭碰到邊，就往另一頭借
    while (hi - lo < need && fits(lo - 0.01)) lo -= 0.01;
    const gap = (hi - lo) / Math.max(1, n - 1), face = Math.max(0.6, Math.min(1, mid));
    return {
      size: Math.min(size, 2 * c.r * Math.sin(gap / 2) - 6), at: Array.from({ length: n }, (_, i) => at(lo + gap * i)),
      line: Array.from({ length: 25 }, (_, i) => at(lo - 0.12 + ((hi - lo + 0.24) * i) / 24)),
      r: c.r, rest: [c.a + c.r * 0.6 * Math.cos(face), c.b + c.r * 0.6 * Math.sin(face)], ring: Math.max(0.7, Math.min(1, c.r / 300)),
    };
  }
  const room = () => [host.clientWidth, host.clientHeight - q('.sab').offsetHeight]; // 扣掉 iPhone 底下那條的位置
  function layArc() {
    const [w, h] = room(), right = V.mode === 'right', X = (u) => (right ? w - u : u);
    const g = V.game, list = [...g.arc.filter((k) => k.k !== 'start'), ...g.arc.filter((k) => k.k === 'start'), { k: 'menu' }], n = list.length;
    const A = plan(w, h, SIZE[V.size] || 66, n), hasStart = list[n - 2]?.k === 'start';
    host.style.setProperty('--key', `${A.size}px`);
    host.dataset.side = right ? 'right' : 'left';
    arcs.innerHTML = '';
    // START 最少用，放最遠的那一頭；選單在最上面；其他照重要順序，從最順手的位置往上排
    list.forEach((k, i) => {
      const [u, v] = A.at[k.k === 'menu' ? n - 1 : hasStart ? (k.k === 'start' ? 0 : i + 1) : i];
      const t = k.k === 'menu' ? '選單' : KEYS[k.k], b = document.createElement('button');
      b.className = 'k'; b.type = 'button';
      b.style.left = `${X(u)}px`; b.style.top = `${h - v}px`;
      if (k.k === 'menu' || k.k === 'ff') b.dataset.tap = k.k; else b.dataset.in = k.k;
      if (k.lock) b.dataset.lock = k.lock;
      b.innerHTML = `<b${t.length > 5 ? ' class="w ww"' : t.length > 1 ? ' class="w"' : ''}>${t}</b>${k.name ? `<span>${A.size < 62 ? k.name.split('、')[0] : k.name}</span>` : ''}`; // 鍵小就只寫第一個意思，字才不會頂到邊
      b.setAttribute('aria-label', `${t} ${k.name || ''}`.trim());
      arcs.appendChild(b);
    });
    rail.setAttribute('points', A.line.map(([u, v]) => `${X(u).toFixed(1)},${(h - v).toFixed(1)}`).join(' '));
    rest = { x: X(A.rest[0]), y: h - A.rest[1] }; ringK = A.ring; goHome();
    // 整片都是拍子的遊戲（節奏）：方向另外放一顆小十字，選關用；拇指往下一點就到
    small?.destroy();
    small = null;
    ring.hidden = g.move === 'none';
    if (ring.hidden) {
      const c = V.arcs[V.mode] || { a: 10, b: 10, r: A.r }, d = Math.min(104, c.r * 0.34), el = document.createElement('div');
      el.className = 'cross';
      el.style.cssText = `left:${X(c.a + c.r * 0.7 * Math.cos(0.34)) - d / 2}px;top:${h - c.b - c.r * 0.7 * Math.sin(0.34) - d / 2}px;width:${d}px;height:${d}px;background-image:url(pad/dpad.webp)`;
      arcs.appendChild(el);
      small = createCross({ el, press: one.press, release: one.release, fx: (e) => { el.className = `cross ${e.dirs.join(' ')}`; } });
    }
    const rows = [...g.legend, ...g.arc.filter((k) => k.lock).map((k) => [`長押 ${KEYS[k.k]}`, '', k.locked])];
    legend.innerHTML = rows.map(([a, k, b]) => `<dt>${a}</dt><dd>${k ? `<b>${KEYS[k]}</b>` : ''}${b}</dd>`).join('');
    legend.hidden = h < 300;
    showSpeed();
  }

  // ---------------------------------------------- 兩手
  function layClassic() {
    const [w, h] = room(), z = SCALE[V.size] || 1, D = Math.min(164 * z, w * 0.44, h * 0.44), AB = Math.min(78 * z, w * 0.21);
    const cy = Math.max(70 + D / 2, Math.min(h * 0.5 - 8, h - 74 - D / 2)); // 十字鍵停在拇指自然落下的高度，不貼著畫面也不貼著底
    classic.innerHTML = '';
    const put = (cls, x, y, bw, bh, attr, text = '') => {
      const b = document.createElement('div');
      b.className = cls;
      b.style.cssText = `left:${x - bw / 2}px;top:${y - bh / 2}px;width:${bw}px;height:${bh}px`;
      for (const k in attr) if (k === 'img') b.style.backgroundImage = `url(pad/${attr.img}.webp)`; else b.setAttribute(k, attr[k]);
      b.innerHTML = text;
      classic.appendChild(b);
      return b;
    };
    const key = (k, x, y, bw, bh) => put('x', x, y, bw, bh, { img: k, 'data-in': k, role: 'button', 'aria-label': KEYS[k] });
    key('l', 66, 34, 116, 52); key('r', w - 66, 34, 116, 52);
    const el = put('cross', 18 + D / 2, cy, D, D, { img: 'dpad', role: 'group', 'aria-label': '方向鍵' });
    cross?.destroy();
    cross = createCross({ el, press: one.press, release: one.release, fx: (e) => { el.className = `cross ${e.dirs.join(' ')}`; } });
    key('a', w - 14 - AB / 2, cy - AB * 0.3, AB, AB); key('b', w - 14 - AB * 1.42, cy + AB * 0.3, AB, AB);
    const y = Math.min(h - 32, cy + D / 2 + 50), pw = Math.min(96, (w - 28 - 18) / 4), px = (i) => 14 + pw / 2 + i * (pw + (w - 28 - pw * 4) / 3);
    key('select', px(0), y, pw, 48); key('start', px(1), y, pw, 48);
    put('x pill', px(2), y, pw, 48, { img: 'pill', 'data-tap': 'ff', role: 'button', 'aria-label': '快轉' }, '<b>快轉</b>');
    put('x', px(3), y, pw, 48, { img: 'menu', 'data-tap': 'menu', role: 'button', 'aria-label': '選單' });
    showSpeed();
  }

  // ---------------------------------------------- 電腦
  function layKeys() {
    const n = V.game.names, row = [['方向鍵', '移動'], ['Z', 'A', n.a], ['X', 'B', n.b], ['Q', 'L', n.l], ['E', 'R', n.r], ['V', 'SELECT', n.select], ['Enter', 'START'], ['Esc', '選單']];
    board.innerHTML = `<p>${row.map(([k, a, b]) => `<span><kbd>${k}</kbd>${a}${b ? `<small>${b}</small>` : ''}</span>`).join('')}</p><button class="btn small" data-tap="ff" type="button"><b>快轉</b></button><button class="btn small" data-tap="menu" type="button">選單</button>`;
    showSpeed();
  }

  // 選單、快轉不是遊戲的鍵：放開才算，滑過去不會誤觸
  host.addEventListener('pointerdown', (e) => {
    const b = e.target.closest('[data-tap]');
    if (!b) return;
    e.preventDefault();
    b.classList.add('on');
    sound('key');
    const up = (u) => {
      if (u.pointerId !== e.pointerId) return;
      b.classList.remove('on');
      removeEventListener('pointerup', up); removeEventListener('pointercancel', up);
      const r = b.getBoundingClientRect();
      if (u.type === 'pointerup' && u.clientX > r.left - 14 && u.clientX < r.right + 14 && u.clientY > r.top - 14 && u.clientY < r.bottom + 14) tap(b.dataset.tap);
    };
    addEventListener('pointerup', up); addEventListener('pointercancel', up);
  });
  // 開選單的那一下不能再變成點擊，不然會穿下去按到剛出現的選單
  host.addEventListener('touchstart', (e) => { if (e.cancelable && e.target.closest('[data-tap], .x')) e.preventDefault(); }, { passive: false });

  function showSpeed() {
    for (const b of host.querySelectorAll('[data-tap="ff"]')) { b.classList.toggle('lit', speed > 1); b.querySelector('b').textContent = speed > 1 ? `${speed} 倍` : '快轉'; }
  }

  // ---------------------------------------------- 用拇指畫一道弧：找出最接近的圓，按鍵就排在那個圓上
  function fit(pts) {
    const n = pts.length, m = (f) => pts.reduce((s, p) => s + f(p), 0) / n, mu = m((p) => p[0]), mv = m((p) => p[1]);
    const c = pts.map(([u, v]) => [u - mu, v - mv, (u - mu) ** 2 + (v - mv) ** 2]), S = (f) => c.reduce((s, p) => s + f(p), 0);
    const uu = S((p) => p[0] * p[0]), vv = S((p) => p[1] * p[1]), uv = S((p) => p[0] * p[1]), uz = S((p) => p[0] * p[2]), vz = S((p) => p[1] * p[2]), det = uu * vv - uv * uv;
    let a = mu + (uz * vv - vz * uv) / det / 2, b = mv + (vz * uu - uz * uv) / det / 2, r = Math.sqrt((a - mu) ** 2 + (b - mv) ** 2 + (uu + vv) / n);
    if (!(r > 90 && r < 760 && a < 80 && b < 190)) { a = 10; b = 10; r = Math.max(180, m((p) => Math.hypot(p[0] - 10, p[1] - 10))); } // 拇指根部不會在螢幕中間：畫得太直或彎反了，圓心就退回角落
    const t = pts.map((p) => Math.atan2(p[1] - b, p[0] - a));
    return { a, b, r, t0: Math.min(...t), t1: Math.max(...t) };
  }
  let ink = null, endTraceTo = null;
  const line = trace.querySelector('polyline'), hint = trace.querySelector('p');
  function startTrace() {
    line.setAttribute('points', '');
    hint.textContent = `${V.mode === 'right' ? '右手' : '左手'}照平常的樣子握著，拇指從下往上畫一道弧`;
    q('.one').hidden = true;
    trace.hidden = false;
    return new Promise((r) => { endTraceTo = r; });
  }
  function closeTrace(done) { trace.hidden = true; q('.one').hidden = false; ink = null; layout(); endTraceTo?.(done); endTraceTo = null; }
  trace.querySelector('button').onclick = () => closeTrace(false);
  trace.addEventListener('pointerdown', (e) => {
    if (ink || e.target.closest('button')) return;
    e.preventDefault();
    ink = { id: e.pointerId, pts: [] };
    try { trace.setPointerCapture(e.pointerId); } catch { /* 合成手指 */ }
  });
  trace.addEventListener('pointermove', (e) => {
    if (!ink || e.pointerId !== ink.id) return;
    const r = trace.getBoundingClientRect();
    ink.pts.push([e.clientX - r.left, e.clientY - r.top]);
    line.setAttribute('points', ink.pts.map((p) => p.join()).join(' '));
  });
  const endInk = (e) => {
    if (!ink || e.pointerId !== ink.id) return;
    const [w, h] = room(), pts = ink.pts;
    ink = null;
    const long = pts.reduce((s, p, i) => (i ? s + Math.hypot(p[0] - pts[i - 1][0], p[1] - pts[i - 1][1]) : 0), 0);
    if (long < 170) { hint.textContent = '太短了，從最下面畫到拇指伸得到的最上面'; line.setAttribute('points', ''); return; }
    V.arcs = { ...V.arcs, [V.mode]: fit(pts.map(([x, y]) => [V.mode === 'right' ? w - x : x, h - y])) };
    sound('lock');
    traced(V.arcs);
    closeTrace(true);
  };
  trace.addEventListener('pointerup', endInk); trace.addEventListener('pointercancel', endInk);
  trace.addEventListener('touchstart', (e) => { if (!e.target.closest('button') && e.cancelable) e.preventDefault(); }, { passive: false });

  // ----------------------------------------------
  function release() { one.releaseAll(); keysOne.releaseAll(); keysTwo.releaseAll(); cross?.releaseAll(); small?.releaseAll(); }
  function layout() {
    if (!V.game || !host.clientWidth) return;
    release();
    const two = V.mode === 'both', keys = V.mode === 'keys';
    q('.one').hidden = two || keys || !trace.hidden;
    classic.hidden = !two;
    board.hidden = !keys;
    if (keys) layKeys(); else if (two) layClassic(); else layArc();
  }
  new ResizeObserver(layout).observe(host);
  addEventListener('blur', release);
  // 保險：螢幕上一根手指都沒有了，就不可能還有鍵被手指按著。
  // iPhone 偶爾不送「放開」（系統手勢、畫面剛換過），沒有這道那顆鍵會一直按著，之後的手指還會被當成第二根
  const sweep = () => { const had = [one.drop(), keysOne.drop(), keysTwo.drop(), cross?.drop(), small?.drop()]; if (had.some(Boolean)) stale(); };
  const lifted = (e) => { if (!e.touches.length) setTimeout(sweep, 0); };
  addEventListener('touchend', lifted, true); addEventListener('touchcancel', lifted, true);
  addEventListener('pointerdown', (e) => { if (e.isPrimary) sweep(); }, true); // 新的第一根手指：之前的一定都不在了
  return {
    release, startTrace,
    // 換遊戲、換手、換大小都走這裡
    show(v) { const g = V.game; V = { ...V, ...v }; if (V.game && (v.game || g !== V.game)) one.set(V.game.p); layout(); },
    speed(v) { speed = v; showSpeed(); },
    hint(on) { host.classList.toggle('hint', on); },
    get engine() { return one; },
  };
}
