// 單手操作引擎：一根拇指在觸控區裡「拖、點、滑、按住」，換成 GBA 的按鍵。
// 只管手勢 → 按鍵，不管畫面長怎樣（用 fx 通知畫面，畫面在 gba_pad.js）。行為全部來自設定（gba_keys.js），沒有任何一款遊戲的特例。
//
//   拖        方向。手指落在哪，哪裡就是中心；拖太遠中心會跟著走，所以往回推一點點就轉向
//   點        主動作（tap）
//   快速一滑  第二動作（flick：any＝任何方向，或 up／down／left／right 各自指定）。往上甩的那種，甩得越長按得越久＝跳得越高
//   按住不動  第三動作（hold）
//   放開      方向再留 keep 毫秒，這段時間裡「點」不會讓角色停下來；推得夠遠就鎖住方向（lock），手指可以離開
//   第二根手指點任何地方＝主動作（手機放在架子上、用兩根手指玩的時候）

const PULSE = 67;   // 點一下要按住多久：GBA 一格 16.7 毫秒，按滿四格，連半速讀按鍵的遊戲也收得到
const GAP = 34;     // 同一顆連按，中間至少放開兩格，遊戲才會當成兩下
const NONE = new Set();

const BASE = {
  move: 'stick',    // stick＝按著方向走；step＝拖一格走一格（選單、戰棋）；none＝不走
  ways: 8,          // 8＝八方向；4＝四方向；side＝橫向優先（橫向動作遊戲，拇指畫弧線時不會誤按上下）
  tap: 'a', tapOnDown: false,
  hold: null, holdMs: 260,
  flick: null, flickMs: 260, flickPx: 26, flickV: 0.4, settleV: 0.16, settleMs: 200, jumpLong: 60, jumpMs: 320,
  keep: 0, lock: false, lockPx: 92, restMs: 170,
  slop: 9, radius: 34, step: 25, stepOn: 84, stepOff: 34, repeatWait: 330,
};

// 依遊戲類型給的預設。每一款遊戲只要指定類型，再蓋掉幾個欄位
export const TYPES = {
  grid: { move: 'step', tap: 'a' },                                                                   // 戰棋、指令選單
  walk: { move: 'stick', ways: 4, tap: 'a' },                                                         // 走格子的 RPG
  top: { move: 'stick', ways: 8, tap: 'b', flick: { any: 'r' }, hold: 'b', keep: 200 },               // 俯視動作
  side: { move: 'stick', ways: 'side', tap: 'b', flick: { up: 'a' }, keep: 240, lock: true },         // 橫向動作
  beat: { move: 'none', tap: 'a', tapOnDown: true },                                                  // 節奏：碰到就算
};

export function createOneHand({ pad, out, fx = () => {}, profile = {} }) {
  let P = { ...BASE, ...profile };

  // ---------------------------------------------- 按鍵：同一顆可能有好幾個來源按著，最後一個放開才算放開
  const count = new Map();
  const press = (k) => { if (!k) return; const n = (count.get(k) || 0) + 1; count.set(k, n); if (n === 1) out(k, true); };
  const release = (k) => { const n = count.get(k); if (!n) return; if (n > 1) count.set(k, n - 1); else { count.delete(k); out(k, false); } };
  const timers = new Set();
  const later = (fn, ms) => { const t = setTimeout(() => { timers.delete(t); fn(); }, ms); timers.add(t); return t; };
  const cancel = (t) => { clearTimeout(t); timers.delete(t); };

  const free = {}; // 每顆鍵什麼時候可以再按下一下
  function pulse(k, ms = PULSE) {
    if (!k) return;
    const now = performance.now(), at = Math.max(now, free[k] || 0);
    if (at - now > 170) return; // 排太多就丟掉，免得手停了遊戲還在動
    free[k] = at + ms + GAP;
    const go = () => { press(k); later(() => release(k), ms); };
    if (at - now < 2) go(); else later(go, at - now);
  }

  // 拖一格走一格：一步一步送，最多排八步；往回拖就把還沒走的丟掉
  const OPP = { up: 'down', down: 'up', left: 'right', right: 'left' };
  const steps = []; let stepping = false;
  function runSteps() {
    if (stepping) return;
    const d = steps.shift();
    if (!d) return;
    stepping = true;
    press(d); fx({ t: 'dir', dirs: [d] });
    later(() => { release(d); later(() => { stepping = false; if (steps.length) runSteps(); else fx({ t: 'dir', dirs: [] }); }, P.stepOff); }, P.stepOn);
  }
  function queueStep(d) { if (steps.length && steps[0] === OPP[d]) steps.length = 0; if (steps.length < 8) steps.push(d); runSteps(); }

  // ---------------------------------------------- 方向
  let dirs = NONE, locked = false, keepT = 0;
  function setDirs(next) {
    let same = next.size === dirs.size;
    for (const d of next) if (!dirs.has(d)) { same = false; press(d); }
    for (const d of dirs) if (!next.has(d)) release(d);
    if (!same) { dirs = new Set(next); fx({ t: 'dir', dirs: [...dirs] }); }
  }
  function setLock(on) { if (locked !== on) { locked = on; fx({ t: 'lock', on }); } }
  function stopDirs() { cancel(keepT); keepT = 0; setLock(false); setDirs(NONE); }
  function keepDirs(ms) { cancel(keepT); if (!ms) return stopDirs(); keepT = later(stopDirs, ms); }
  function dirOf(dx, dy) {
    const s = new Set(), ax = Math.abs(dx), ay = Math.abs(dy);
    const h = dx < 0 ? 'left' : 'right', v = dy < 0 ? 'up' : 'down';
    if (P.ways === 4) s.add(ax >= ay ? h : v);
    else if (P.ways === 'side') { if (ay > ax * 1.7) s.add(v); else s.add(h); }
    else { if (ax > ay * 0.414) s.add(h); if (ay > ax * 0.414) s.add(v); }
    return s;
  }

  // ---------------------------------------------- 手指
  let F = null;             // 主手指
  const extra = new Map();  // 其他手指
  // 用手指真正動的時間算快慢，不是程式收到的時間：模擬器忙的時候事件會晚到、擠在一起
  const clock = (e) => { const n = performance.now(); return Math.abs(n - e.timeStamp) < 1000 ? e.timeStamp : n; };
  const pos = (e) => { const r = pad.getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top }; };
  function recent(h, ms) { // 最近 ms 毫秒的位移與速度
    const b = h[h.length - 1]; let a = h[0];
    for (const s of h) if (b[0] - s[0] >= ms) a = s; else break;
    const dt = Math.max(1, b[0] - a[0]);
    return { dx: b[1] - a[1], dy: b[2] - a[2], vx: (b[1] - a[1]) / dt, vy: (b[2] - a[2]) / dt };
  }

  function down(e) {
    e.preventDefault();
    if (F) { extra.set(e.pointerId, P.tap); press(P.tap); fx({ t: 'act', k: P.tap, kind: 'tap', ...pos(e) }); return; }
    try { pad.setPointerCapture(e.pointerId); } catch { /* 有些環境的合成手指不能抓 */ }
    const { x, y } = pos(e), now = clock(e);
    F = { id: e.pointerId, x0: x, y0: y, ox: x, oy: y, x, y, px: x, t0: now, mode: 'press', hist: [[now, x, y]], n: 0 };
    fx({ t: 'touch', x, y });
    if (P.tapOnDown) { F.mode = 'instant'; press(P.tap); fx({ t: 'act', k: P.tap, kind: 'tap', x, y }); return; }
    if (dirs.size) { // 方向還留著：先看是不是「點」；停住不動就代表要停下來
      cancel(keepT); keepT = 0;
      F.restT = later(() => { if (F && F.mode === 'press') { stopDirs(); F.rested = true; } }, P.restMs);
    }
    if (P.hold) F.holdT = later(() => { if (F && F.mode === 'press') { F.mode = 'hold'; F.held = P.hold; press(P.hold); fx({ t: 'act', k: P.hold, kind: 'hold', x: F.x, y: F.y }); } }, P.holdMs);
  }

  function endJump(lifted) {
    if (!F?.jump) return;
    // 甩得越長按得越久（跳得越高）；手指往回拉就馬上放掉。再短也要按滿一下，遊戲才收得到
    const k = F.jump, far = Math.max(0, Math.min(1, (F.jumpY - F.top - 18) / (P.jumpLong - 18)));
    const left = (lifted ? PULSE + far * (P.jumpMs - PULSE) : PULSE) - (performance.now() - F.jumpAt);
    cancel(F.jumpT); F.jump = null; F.jumped = true;
    if (left > 2) later(() => release(k), left); else release(k);
  }

  function move(e) {
    if (!F || e.pointerId !== F.id) return;
    const { x, y } = e.still ? F : pos(e), now = e.still ? performance.now() : clock(e);
    F.x = x; F.y = y;
    F.hist.push([now, x, y]);
    while (F.hist.length > 2 && now - F.hist[0][0] > 130) F.hist.shift();
    if (F.mode === 'instant') return;
    if (F.mode === 'press' || F.mode === 'hold') {
      if (Math.hypot(x - F.ox, y - F.oy) < (F.mode === 'hold' ? P.slop * 1.6 : P.slop)) return;
      F.mode = 'drag'; F.tDrag = now; cancel(F.holdT); cancel(F.restT);
    }
    if (P.move === 'step') { stepMove(now); return; }
    if (P.move === 'none') return;

    // 往上一甩：不等手指放開就送出去；手指往回拉或放開就放掉（按得久跳得高）
    const up = P.flick?.up;
    if (up && !F.jump) {
      const v = recent(F.hist, 55);
      if (v.vy < -P.flickV && v.dy < -14 && -v.dy > Math.abs(v.dx) * 1.1) {
        F.jump = up; F.jumpAt = performance.now(); F.top = y; F.jumpY = Math.max(...F.hist.map((s) => s[2])); F.flew = true; F.ox = x; press(up);
        F.jumpT = later(() => endJump(), 460);
        fx({ t: 'act', k: up, kind: 'flick', x, y });
      }
    }
    if (F.jump) { F.top = Math.min(F.top, y); F.oy = y; if (y - F.top > 12) { endJump(); F.oy = y; } }
    if (F.jumped) { F.oy = y; F.jumped = false; }

    const dx = x - F.ox, dy = y - F.oy, d = Math.hypot(dx, dy);
    // 甩過之後左右要拉開一點才算換方向：往上甩難免歪，不該因此轉身
    let next = (F.flew ? Math.abs(dx) < 24 : d < P.slop) ? (dirs.size ? dirs : NONE) : dirOf(dx, dy);
    // 上下已經拿去當「甩」的方向，要推過去停住才算按下那個方向，免得甩得慢一點就變成按上（開門、存檔、爬梯）
    for (const s of ['up', 'down']) {
      if (!next.has(s) || dirs.has(s) || !P.flick?.[s]) continue;
      const v = recent(F.hist, 60);
      if (now - F.tDrag < P.settleMs && Math.hypot(v.vx, v.vy) > P.settleV) { next = dirs; settle(); } else if (now - F.tDrag < 90) { next = dirs; settle(); }
    }
    const was = [...dirs].join(); setDirs(next);
    if ([...dirs].join() !== was) { F.px = x; F.sent = true; if (locked) setLock(false); }
    if (d > P.radius) { F.ox = x - (dx / d) * P.radius; F.oy = y - (dy / d) * P.radius; }
    if (P.lock && !locked && (dirs.has('left') || dirs.has('right')) && Math.abs(x - F.px) > P.lockPx) setLock(true);
    fx({ t: 'move', x, y, ox: F.ox, oy: F.oy });
  }

  // 手指停住就不會再有移動事件，所以自己過一下再看一次
  function settle() { cancel(F.setT); const f = F; f.setT = later(() => { if (F === f && f.mode === 'drag' && !f.jump) move({ pointerId: f.id, still: true }); }, 60); }

  function endRepeat(f = F) { if (f?.rep) { release(f.rep); f.rep = null; fx({ t: 'dir', dirs: [] }); } }

  function stepMove(now) {
    const dx = F.x - F.ox, dy = F.y - F.oy, h = Math.abs(dx) >= Math.abs(dy), far = h ? Math.abs(dx) : Math.abs(dy);
    if (F.rep) { if (Math.hypot(F.x - F.rx, F.y - F.ry) < 10) return; endRepeat(); F.ox = F.x; F.oy = F.y; return; }
    if (far >= (F.n ? P.step : P.step * 0.6)) {
      const d = h ? (dx < 0 ? 'left' : 'right') : (dy < 0 ? 'up' : 'down');
      const n = Math.max(1, Math.floor(far / P.step));
      for (let i = 0; i < n; i++) queueStep(d);
      F.n += n; F.dir = d;
      if (h) { F.ox = Math.abs(dx) < P.step ? F.x : F.ox + Math.sign(dx) * P.step * n; F.oy = F.y; } else { F.oy = Math.abs(dy) < P.step ? F.y : F.oy + Math.sign(dy) * P.step * n; F.ox = F.x; }
      cancel(F.repT);
      F.repT = later(function again() { // 拖過去停住＝按住那個方向，用遊戲自己的連續移動速度
        if (!F || !F.dir || F.rep) return;
        if ((F.dir === 'left' || F.dir === 'right' ? Math.abs(F.x - F.x0) : Math.abs(F.y - F.y0)) < 40) return;
        if (stepping || steps.length) { F.repT = later(again, 40); return; }
        F.rx = F.x; F.ry = F.y; F.rep = F.dir; press(F.rep); fx({ t: 'dir', dirs: [F.rep] });
      }, P.repeatWait);
    }
    fx({ t: 'move', x: F.x, y: F.y, ox: F.ox, oy: F.oy });
  }

  function up(e, cancelled) {
    if (extra.has(e.pointerId)) { release(extra.get(e.pointerId)); extra.delete(e.pointerId); return; }
    if (!F || e.pointerId !== F.id) return;
    const f = F, now = clock(e);
    endJump(true);
    F = null;
    cancel(f.holdT); cancel(f.restT); cancel(f.repT); cancel(f.setT); endRepeat(f);
    fx({ t: 'end' });
    if (f.held) release(f.held);
    if (f.mode === 'instant') { release(P.tap); return; }
    if (cancelled) { steps.length = 0; stopDirs(); return; }
    if (f.mode === 'press') {
      if (f.rested) return; // 這一下是用來煞車的，不是攻擊
      pulse(P.tap); fx({ t: 'act', k: P.tap, kind: 'tap', x: f.x, y: f.y });
      if (dirs.size && !locked) keepDirs(P.keep);
      return;
    }
    if (f.mode === 'hold' || P.move !== 'stick') return;
    const dx = f.x - f.x0, dy = f.y - f.y0, far = Math.hypot(dx, dy), v = recent(f.hist, 70);
    // 甩和輕推的差別在放開那一刻還有沒有速度：輕推（選單裡移一格）放開前就慢下來了
    const fast = now - f.hist[f.hist.length - 1][0] < 70 && Math.hypot(v.vx, v.vy) > P.flickV;
    if (P.flick && !f.flew && fast && now - f.t0 < P.flickMs && far > P.flickPx * (P.flick.any ? 1 : 0.7)) {
      const side = Math.abs(dx) >= Math.abs(dy) ? (dx < 0 ? 'left' : 'right') : (dy < 0 ? 'up' : 'down');
      const k = P.flick.any || P.flick[side];
      if (k) {
        // 任何方向都能滑的（翻滾）要連方向一起送；指定方向的（跳）不要動到正在走的方向
        if (P.flick.any) setDirs(dirOf(dx, dy));
        pulse(k, 70); fx({ t: 'act', k, kind: 'flick', x: f.x, y: f.y });
        if (!locked) keepDirs(P.flick.any ? 150 : P.keep);
        return;
      }
    }
    if (!f.flew && !f.sent && far > P.slop * 1.5) for (const d of dirOf(dx, dy)) pulse(d, P.stepOn); // 推一小下就放開、還沒按到方向：補按一下
    if (!locked) keepDirs(P.keep);
  }

  const on = { pointerdown: down, pointermove: move, pointerup: (e) => up(e, false), pointercancel: (e) => up(e, true), contextmenu: (e) => e.preventDefault() };
  for (const k in on) pad.addEventListener(k, on[k]);
  // iOS：雙擊放大、長押選單都要擋在觸控事件
  const stop = (e) => { if (e.cancelable) e.preventDefault(); };
  pad.addEventListener('touchstart', stop, { passive: false });

  function releaseAll() {
    F = null;
    for (const t of timers) clearTimeout(t);
    timers.clear(); steps.length = 0; stepping = false; extra.clear();
    dirs = NONE; setLock(false);
    for (const k of [...count.keys()]) { count.delete(k); out(k, false); }
    fx({ t: 'end' });
  }
  // 手指其實已經不在螢幕上（放開那一下沒送到）：當成取消。回傳有沒有東西要收
  function drop() {
    const had = !!F || extra.size > 0;
    for (const id of [...extra.keys()]) up({ pointerId: id }, true);
    if (F) up({ pointerId: F.id, timeStamp: performance.now() }, true);
    return had;
  }
  return {
    press, release, pulse, releaseAll, drop,
    get profile() { return P; },
    set(p) { releaseAll(); P = { ...BASE, ...p }; },
    tune(p) { Object.assign(P, p); },
    stop: stopDirs,
    destroy() { releaseAll(); for (const k in on) pad.removeEventListener(k, on[k]); pad.removeEventListener('touchstart', stop); },
  };
}

// 實體感的按鍵（兩種模式共用）：手指滑到旁邊那顆就換過去。
// data-lock＝長押會鎖住，手指就能離開，再點一下解除：hold 一直按著（集氣、加速），turbo 自動連射
export function createKeys({ root, press, release, fx = () => {}, lockMs = 480 }) {
  const fingers = new Map(); // pointerId → { el, held, t }
  const locks = new Map();   // 鍵 → { el, held, beat, off }
  const keyAt = (e) => { const el = document.elementFromPoint(e.clientX, e.clientY)?.closest?.('[data-in]'); return el && root.contains(el) ? el : null; };

  function unlock(k) {
    const L = locks.get(k);
    if (!L) return;
    locks.delete(k); clearInterval(L.beat); clearTimeout(L.off);
    L.el.classList.remove('locked');
    if (L.held) release(k);
    fx({ t: 'keylock', k, on: false });
  }
  function lock(f) {
    const el = f.el, k = el.dataset.in, L = { el, held: true };
    f.held = false; // 這顆鍵從手指交給鎖
    locks.set(k, L); el.classList.add('locked');
    if (el.dataset.lock === 'turbo') {
      release(k); L.held = false;
      const beat = () => { press(k); L.held = true; L.off = setTimeout(() => { release(k); L.held = false; }, 50); };
      L.beat = setInterval(beat, 100); beat();
    }
    fx({ t: 'keylock', k, on: true, kind: el.dataset.lock });
  }
  function enter(f, el) {
    f.el = el;
    if (!el) return;
    const k = el.dataset.in;
    el.classList.add('on'); fx({ t: 'key', k, el });
    if (locks.has(k)) { unlock(k); return; } // 解除的這一下不再送出按鍵
    press(k); f.held = true;
    if (el.dataset.lock) f.t = setTimeout(() => { if (f.el === el) lock(f); }, lockMs);
  }
  function leave(f) {
    clearTimeout(f.t);
    const el = f.el; f.el = null;
    if (!el) return;
    el.classList.remove('on');
    if (f.held) { f.held = false; release(el.dataset.in); }
  }
  const down = (e) => {
    const el = e.target.closest('[data-in]');
    if (!el) return;
    e.preventDefault();
    try { el.releasePointerCapture(e.pointerId); } catch { /* 本來就沒抓 */ }
    const f = {}; fingers.set(e.pointerId, f); enter(f, el);
  };
  const move = (e) => { const f = fingers.get(e.pointerId); if (!f) return; const el = keyAt(e); if (el && el !== f.el) { leave(f); enter(f, el); } };
  const up = (e) => { const f = fingers.get(e.pointerId); if (!f) return; fingers.delete(e.pointerId); leave(f); };
  const stop = (e) => { if (e.cancelable && e.target.closest('[data-in]')) e.preventDefault(); };
  const menu = (e) => { if (e.target.closest('[data-in]')) e.preventDefault(); };
  root.addEventListener('pointerdown', down); root.addEventListener('contextmenu', menu);
  root.addEventListener('touchstart', stop, { passive: false });
  addEventListener('pointermove', move); addEventListener('pointerup', up); addEventListener('pointercancel', up);
  const releaseAll = () => { for (const f of fingers.values()) leave(f); fingers.clear(); for (const k of [...locks.keys()]) unlock(k); };
  const drop = () => { const had = fingers.size > 0; for (const f of fingers.values()) leave(f); fingers.clear(); return had; }; // 鎖住的鍵不算
  return {
    releaseAll, drop,
    destroy() {
      releaseAll();
      root.removeEventListener('pointerdown', down); root.removeEventListener('contextmenu', menu); root.removeEventListener('touchstart', stop);
      removeEventListener('pointermove', move); removeEventListener('pointerup', up); removeEventListener('pointercancel', up);
    },
  };
}

// 經典十字鍵：手指在整個方塊裡滑都算，八方向；中央留一小塊不動
export function createCross({ el, press, release, fx = () => {}, dead = 0.16 }) {
  let id = null, on = new Set();
  function set(next) { for (const d of next) if (!on.has(d)) press(d); for (const d of on) if (!next.has(d)) release(d); if (next.size !== on.size || [...next].some((d) => !on.has(d))) fx({ t: 'cross', dirs: [...next] }); on = next; }
  function read(e) {
    const r = el.getBoundingClientRect(), x = (e.clientX - r.left) / r.width - 0.5, y = (e.clientY - r.top) / r.height - 0.5, s = new Set();
    if (Math.hypot(x, y) < dead) return s;
    if (Math.abs(x) > Math.abs(y) * 0.5) s.add(x < 0 ? 'left' : 'right');
    if (Math.abs(y) > Math.abs(x) * 0.5) s.add(y < 0 ? 'up' : 'down');
    return s;
  }
  const down = (e) => { if (id !== null) return; e.preventDefault(); id = e.pointerId; try { el.setPointerCapture(id); } catch { /* 合成手指 */ } set(read(e)); };
  const move = (e) => { if (e.pointerId === id) set(read(e)); };
  const up = (e) => { if (e.pointerId === id) { id = null; set(new Set()); } };
  const stop = (e) => { if (e.cancelable) e.preventDefault(); };
  const ev = { pointerdown: down, pointermove: move, pointerup: up, pointercancel: up, contextmenu: stop };
  for (const k in ev) el.addEventListener(k, ev[k]);
  el.addEventListener('touchstart', stop, { passive: false });
  const releaseAll = () => { id = null; set(new Set()); };
  const drop = () => { const had = id !== null; if (had) releaseAll(); return had; };
  return { releaseAll, drop, destroy() { releaseAll(); for (const k in ev) el.removeEventListener(k, ev[k]); el.removeEventListener('touchstart', stop); } };
}
