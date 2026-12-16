// 口袋的機身（GBA 頁和整個口袋共用）。外觀有兩種：
//   RG35XX SP：掌機預覽版那台（F:\RG35XXSP\tools\web_shell.html），只做直拿。
//   Delta 外觀：從 deltastyles.com 下載、家裡轉過的（tools/skin_import.py），直拿橫拿都照外觀檔排。別人的作品，圖只從家裡送。
// 所有操作都走同一條路：觸控／按鍵 → 按住哪些鍵（a、b、up…、menu、quickSave…）→ 交給頁面（遊戲或口袋）或選單。
// 「螢幕」是頁面給的一個元素（遊戲頁的 #screen、口袋的 #app），機身只負責把它擺到螢幕的位置。
import { vault } from './vault.js?v=2612162114';

export const RG35 = { id: 'rg35', family: 'RG35XX SP', variant: '', builtin: true };
const STORE = 'mypocket.gbaSkin'; // 遊戲和口袋用同一套外觀

export function deviceHTML(fill = false) {
  return `<div class="device${fill ? ' fill' : ''}">
    <div class="screenwrap"><div class="screen-slot" id="pkslot"></div></div>
    <div class="shoulders"><div class="k sh" data-in="l">L</div><div class="k sh" data-in="r">R</div></div>
    <div class="pad">
      <div class="dpad" id="dpad">
        <div class="arm h"></div><div class="arm v"></div><div class="hub"></div>
        <div class="dir d-up" data-d="up">▲</div><div class="dir d-down" data-d="down">▼</div><div class="dir d-left" data-d="left">◀</div><div class="dir d-right" data-d="right">▶</div>
      </div>
      <div class="face">
        <div class="k f-x" data-in="a">X</div><div class="k f-y" data-in="b">Y</div>
        <div class="k f-a" data-in="a">A</div><div class="k f-b" data-in="b">B</div>
      </div>
    </div>
    <div class="sys"><div class="k" data-in="select">SELECT</div><div class="k" id="kmenu" data-in="menu">MENU</div><div class="k" data-in="start">START</div></div>
  </div>`;
}
export const SKIN_HTML = '<div class="skin" id="skin" hidden><div id="skinclip"><canvas id="skinglow" width="40" height="40"></canvas></div></div><img class="skinimg" id="skinimg" alt="" hidden>';

// screen：要擺進螢幕的元素；stage：裝 RG35XX SP 機身的外框（會捲動也沒關係）；menuHost：選單（.hm）
// actions：down(n)／up(n)（回傳 false＝這下不算送出，放開時不用通知）、menuRows()、menuAct(row)、menuOpen()、menuClose()、
//          statusText()、layoutChanged()、glowSource()（氛圍光要抄的畫布）
export function createPad({ screen, stage, menuHost, actions }) {
  const $ = (id) => document.getElementById(id);
  let skins = [RG35];
  let skin = RG35;
  let rep = null; // 目前用的版面（外觀檔的直或橫）
  let orient = '';
  let geo = { s: 1, ox: 0, oy: 0 };
  let shown = true; // 機身有沒有擺出來（口袋可以收起來）

  // ------------------------------------------------ 按鍵：每個來源（一根手指、鍵盤、測試）各自記著按住哪些
  const sources = new Map();
  let held = new Set();
  const routed = new Set(); // 交給頁面、還沒放開的
  function setSource(key, names) {
    if (names && names.size) sources.set(key, names); else sources.delete(key);
    const now = new Set();
    for (const s of sources.values()) for (const n of s) now.add(n);
    for (const n of now) if (!held.has(n)) down(n);
    for (const n of held) if (!now.has(n)) up(n);
    held = now;
  }
  function releaseAll() { for (const k of [...sources.keys()]) setSource(k, null); fingers.clear(); }
  function down(n) {
    if (navigator.vibrate) navigator.vibrate(8);
    if (menu.open) { menu.key(n); return; }
    if (n === 'menu') { menu.show(); return; }
    if (actions.down(n) !== false) routed.add(n);
  }
  function up(n) { if (routed.delete(n)) actions.up?.(n); }
  // 方向：離中心太近就維持原方向；斜角（±22.5° 內）同時按兩個
  function dirNames(map, dx, dy, r, prev) {
    if (Math.hypot(dx, dy) < r * 0.12) return prev || new Set();
    const ax = Math.abs(dx), ay = Math.abs(dy), k = 0.414, out = new Set();
    if (ay > ax * k) out.add(map[dy < 0 ? 'up' : 'down']);
    if (ax > ay * k) out.add(map[dx < 0 ? 'left' : 'right']);
    out.delete(undefined);
    return out;
  }

  // ------------------------------------------------ RG35XX SP 機身上的按鍵
  stage.querySelectorAll('.device .k[data-in]').forEach((el) => {
    const names = new Set(el.dataset.in.split(' '));
    const ids = new Set();
    el.addEventListener('pointerdown', (e) => { e.preventDefault(); el.setPointerCapture(e.pointerId); ids.add(e.pointerId); el.classList.add('on'); setSource(`p${e.pointerId}`, names); });
    const end = (e) => { if (!ids.delete(e.pointerId)) return; if (!ids.size) el.classList.remove('on'); setSource(`p${e.pointerId}`, null); };
    el.addEventListener('pointerup', end); el.addEventListener('pointercancel', end); el.addEventListener('lostpointercapture', end);
  });
  {
    const dpad = stage.querySelector('#dpad'), dirs = [...dpad.querySelectorAll('.dir')];
    const MAP = { up: 'up', down: 'down', left: 'left', right: 'right' };
    let pid = null, cur = null;
    const paint = () => dirs.forEach((d) => d.classList.toggle('on', !!cur?.has(d.dataset.d)));
    const at = (e) => { const r = dpad.getBoundingClientRect(); return dirNames(MAP, e.clientX - r.left - r.width / 2, e.clientY - r.top - r.height / 2, r.width, cur); };
    dpad.addEventListener('pointerdown', (e) => { e.preventDefault(); if (pid !== null) return; pid = e.pointerId; dpad.setPointerCapture(pid); cur = at(e); paint(); setSource('dpad', cur); });
    dpad.addEventListener('pointermove', (e) => { if (e.pointerId !== pid) return; cur = at(e); paint(); setSource('dpad', cur); });
    const end = (e) => { if (e.pointerId !== pid) return; pid = null; cur = null; paint(); setSource('dpad', null); };
    dpad.addEventListener('pointerup', end); dpad.addEventListener('pointercancel', end); dpad.addEventListener('lostpointercapture', end);
  }
  const slot = stage.querySelector('#pkslot');

  // ------------------------------------------------ Delta 外觀
  const skinEl = $('skin'), img = $('skinimg'), glowCv = $('skinglow'), clip = $('skinclip');
  const glowCtx = glowCv.getContext('2d');
  let glowT = 0;
  (function glowLoop(t) { // 一秒約 20 次，把畫面抄到小畫布上
    requestAnimationFrame(glowLoop);
    if (skin.builtin || !shown || glowCv.hidden || t - glowT < 50) return;
    glowT = t;
    const c = actions.glowSource?.();
    if (c && c.width) try { glowCtx.drawImage(c, 0, 0, glowCv.width, glowCv.height); } catch { /* 還沒畫 */ }
  })(0);

  // 這個外觀擺得下嗎：橫拿時要有橫的版面（RG35XX SP 只有直的，矮到放不下也不行）
  function fits() {
    const vw = window.innerWidth, vh = window.innerHeight;
    if (skin.builtin) return vh >= 560 || vh >= vw;
    return vw <= vh || !!skin.landscape || !skin.portrait;
  }
  const place = (r) => {
    Object.assign(screen.style, { position: 'fixed', left: `${r.x}px`, top: `${r.y}px`, width: `${r.w}px`, height: `${r.h}px`, right: 'auto', bottom: 'auto', zIndex: 6 });
    screen.style.setProperty('--sw', `${r.w}px`);
  };
  function layout() {
    const ON = shown;
    stage.hidden = !ON || !skin.builtin;
    skinEl.hidden = img.hidden = !ON || skin.builtin;
    if (!ON) { // 收起來：螢幕回到整個畫面
      for (const p of ['position', 'left', 'top', 'width', 'height', 'right', 'bottom', 'zIndex']) screen.style[p] = '';
      screen.style.removeProperty('--sw');
      document.body.style.background = '';
      actions.layoutChanged?.();
      return;
    }
    if (skin.builtin) {
      document.body.style.background = '';
      const r = slot.getBoundingClientRect();
      place({ x: r.left, y: r.top, w: r.width, h: r.height });
      actions.layoutChanged?.();
      return;
    }
    const vw = window.innerWidth, vh = window.innerHeight, land = vw > vh;
    const o = land && skin.landscape ? 'landscape' : skin.portrait ? 'portrait' : 'landscape';
    rep = skin[o];
    const s = Math.min(vw / rep.w, vh / rep.h);
    const W = rep.w * s, H = rep.h * s;
    geo = { s, ox: (vw - W) / 2, oy: land ? (vh - H) / 2 : vh - H }; // 直拿靠下：按鍵在拇指那邊
    if (orient !== `${skin.id}/${o}`) { orient = `${skin.id}/${o}`; img.src = vault.media(`/m/skin/${skin.id}/${o}.webp`); }
    Object.assign(img.style, { left: `${geo.ox}px`, top: `${geo.oy}px`, width: `${W}px`, height: `${H}px` });
    const f = rep.screen;
    place({ x: geo.ox + f.x * s, y: geo.oy + f.y * s, w: f.width * s, h: f.height * s });
    document.body.style.background = skinEl.style.background = rep.bg;
    // 氛圍光（Solo Plastic 那種）：同一個畫面縮小、模糊、加飽和，墊在螢幕後面；只留在機身圖範圍內
    const g = rep.glow?.[0];
    glowCv.hidden = !g || !actions.glowSource;
    if (g) {
      Object.assign(clip.style, { left: `${geo.ox}px`, top: `${geo.oy}px`, width: `${W}px`, height: `${H}px` });
      Object.assign(glowCv.style, { left: `${g.frame.x * s}px`, top: `${g.frame.y * s}px`, width: `${g.frame.width * s}px`, height: `${g.frame.height * s}px`,
        filter: `blur(${g.blur * s * (rep.w > 1000 ? 3 : 1)}px) saturate(${g.saturate})` });
    }
    actions.layoutChanged?.();
  }
  function pick(mx, my) { // 先找真的按在上面的（重疊時取小的），再找邊緣延伸範圍內最近的
    let best = null, bestA = Infinity;
    for (const it of rep.items) {
      const f = it.frame;
      if (mx >= f.x && mx <= f.x + f.width && my >= f.y && my <= f.y + f.height && f.width * f.height < bestA) { best = it; bestA = f.width * f.height; }
    }
    if (best) return best;
    let bd = Infinity;
    for (const it of rep.items) {
      const f = it.frame, e = { ...rep.edges, ...(it.edges || {}) };
      if (mx >= f.x - (e.left || 0) && mx <= f.x + f.width + (e.right || 0) && my >= f.y - (e.top || 0) && my <= f.y + f.height + (e.bottom || 0)) {
        const d = Math.hypot(mx - f.x - f.width / 2, my - f.y - f.height / 2);
        if (d < bd) { bd = d; best = it; }
      }
    }
    return best;
  }
  const fingers = new Map(); // pointerId → { item, names }
  function namesAt(e, prev) {
    const mx = (e.clientX - geo.ox) / geo.s, my = (e.clientY - geo.oy) / geo.s;
    const it = pick(mx, my);
    if (!it) return { item: null, names: new Set() };
    if (Array.isArray(it.inputs)) return { item: it, names: new Set(it.inputs) };
    const f = it.frame;
    return { item: it, names: dirNames(it.inputs, mx - f.x - f.width / 2, my - f.y - f.height / 2, Math.min(f.width, f.height), prev?.item === it ? prev.names : null) };
  }
  // 螢幕蓋在這層上面，所以按得到這裡的一定在螢幕外
  skinEl.addEventListener('pointerdown', (e) => {
    e.preventDefault();
    skinEl.setPointerCapture(e.pointerId);
    const f = namesAt(e);
    fingers.set(e.pointerId, f);
    setSource(`p${e.pointerId}`, f.names);
  });
  skinEl.addEventListener('pointermove', (e) => {
    const prev = fingers.get(e.pointerId);
    if (!prev) return;
    const f = namesAt(e, prev); // 手指滑到別顆就換按那顆（Delta 也是這樣）
    fingers.set(e.pointerId, f);
    setSource(`p${e.pointerId}`, f.names);
  });
  const lift = (e) => { if (fingers.delete(e.pointerId)) setSource(`p${e.pointerId}`, null); };
  skinEl.addEventListener('pointerup', lift); skinEl.addEventListener('pointercancel', lift); skinEl.addEventListener('lostpointercapture', lift);
  for (const el of [stage, skinEl]) {
    el.addEventListener('touchmove', (e) => { if (!e.target.closest('.screen-slot')) e.preventDefault(); }, { passive: false });
    el.addEventListener('contextmenu', (e) => e.preventDefault());
    // 手指離開時不要變成一下「點」：按鍵可能把機身收起來，底下的頁面會被點到
    el.addEventListener('touchend', (e) => { if (e.cancelable && !e.target.closest('.screen-slot')) e.preventDefault(); }, { passive: false });
  }

  function apply(next) {
    skin = next;
    localStorage.setItem(STORE, skin.id);
    releaseAll(); // 換外觀前全部放開
    if (skin.builtin) orient = '';
    layout();
    if (menu.open) menu.render();
  }
  let rt;
  const relayout = () => { clearTimeout(rt); rt = setTimeout(layout, 120); };
  window.addEventListener('resize', relayout);
  stage.addEventListener('scroll', () => { if (shown && skin.builtin) layout(); }, { passive: true });
  if (window.ResizeObserver) new ResizeObserver(() => { if (shown && skin.builtin) layout(); }).observe(slot);

  // ------------------------------------------------ 選單（跟掌機一樣，用按鍵操作；也可以直接點）
  const hm = menuHost;
  const families = () => [...new Set(skins.map((x) => x.family))];
  const variants = () => skins.filter((x) => x.family === skin.family);
  function cycle(list, cur, d) { const i = list.indexOf(cur); return list[(i + d + list.length) % list.length]; }
  const menu = {
    open: false, sel: 0, confirm: '',
    rows() { return actions.menuRows(); },
    show() { this.open = true; this.sel = 0; this.confirm = ''; releaseAll(); actions.menuOpen?.(); hm.hidden = false; this.render(); },
    hide() { this.open = false; hm.hidden = true; actions.menuClose?.(); },
    render() {
      const rows = this.rows();
      this.sel = Math.min(this.sel, rows.length - 1);
      const credit = skin.builtin ? '' : `<i>外觀：${esc(skin.family)}${skin.author ? ` by ${esc(skin.author)}` : ''}</i>`;
      hm.innerHTML = `<div class="hm-head"><b>選單</b><span>${esc(actions.statusText?.() || '')}</span></div>
        <div class="hm-list">${rows.map((r, i) => `<div class="hm-row${i === this.sel ? ' on' : ''}" data-i="${i}">
          <span>${esc(r.label)}${r.note ? `<small>${esc(r.note)}</small>` : ''}</span>
          ${r.cyc ? `<em><i data-d="-1">‹</i>${esc(r.value)}<i data-d="1">›</i></em>` : ''}</div>`).join('')}</div>
        <div class="hm-foot"><span>↑↓ 選　←→ 換　A 確定　B 返回</span>${credit}</div>`;
      hm.querySelector('.hm-row.on')?.scrollIntoView({ block: 'nearest' });
    },
    change(row, d) {
      if (row.id === 'skin') { const fam = cycle(families(), skin.family, d); apply(skins.find((x) => x.family === fam)); }
      else if (row.id === 'color') apply(cycle(variants(), skin, d));
      else actions.menuChange?.(row, d);
      this.render();
    },
    act(row) {
      if (row.cyc) { this.change(row, 1); return; }
      if (row.confirm && this.confirm !== row.id) { this.confirm = row.id; this.render(); return; } // 要按兩次的（重新開始）
      this.confirm = '';
      actions.menuAct(row);
    },
    key(n) {
      const rows = this.rows();
      if (n === 'up' || n === 'down') { this.sel = (this.sel + (n === 'up' ? -1 : 1) + rows.length) % rows.length; this.confirm = ''; this.render(); }
      else if (n === 'left' || n === 'right') { if (rows[this.sel].cyc) this.change(rows[this.sel], n === 'left' ? -1 : 1); }
      else if (n === 'a' || n === 'start') this.act(rows[this.sel]);
      else if (n === 'b' || n === 'menu') { if (this.confirm) { this.confirm = ''; this.render(); } else this.hide(); }
    },
    tap(e) {
      const el = document.elementsFromPoint(e.clientX, e.clientY);
      const arrow = el.find((x) => x.dataset?.d && x.closest?.('.hm-row'));
      const row = el.find((x) => x.classList?.contains('hm-row'));
      if (!row) return;
      const rows = this.rows(), i = +row.dataset.i;
      if (arrow) { this.sel = i; this.change(rows[i], +arrow.dataset.d); return; }
      if (this.sel !== i) { this.sel = i; this.confirm = ''; this.render(); }
      this.act(rows[i]);
    },
  };
  hm.addEventListener('pointerdown', (e) => { e.preventDefault(); e.stopPropagation(); menu.tap(e); });
  hm.addEventListener('pointerup', (e) => e.stopPropagation());
  hm.addEventListener('click', (e) => e.stopPropagation());
  // 鍵盤：選單開著時方向鍵／Enter／Esc 操作選單
  const KEYS = { ArrowUp: 'up', ArrowDown: 'down', ArrowLeft: 'left', ArrowRight: 'right', Enter: 'a', ' ': 'a', Escape: 'b', Backspace: 'b' };
  window.addEventListener('keydown', (e) => {
    if (!menu.open || !KEYS[e.key] || !e.isTrusted) return;
    e.preventDefault(); e.stopImmediatePropagation();
    if (!e.repeat || KEYS[e.key] !== 'a') menu.key(KEYS[e.key]);
  }, true);
  window.addEventListener('keyup', (e) => { if (menu.open && KEYS[e.key]) e.stopPropagation(); }, true);

  layout();
  return {
    menu,
    apply,
    layout,
    fits,
    skinRows() {
      const r = [{ id: 'skin', label: '外觀', value: skin.family, cyc: true }];
      if (variants().length > 1) r.push({ id: 'color', label: '顏色', value: skin.variant, cyc: true });
      return r;
    },
    setShown(on) { if (on === shown) return; shown = on; releaseAll(); if (!on && menu.open) menu.hide(); layout(); },
    get shown() { return shown; },
    async loadSkins() {
      try {
        const j = await vault.api('/api/skins/index');
        skins = [RG35, ...j.skins.filter((x) => x.portrait || x.landscape)];
      } catch { /* 家裡沒有外觀就只有 RG35XX SP */ }
      const want = localStorage.getItem(STORE);
      const s = skins.find((x) => x.id === want);
      if (s && s !== skin) apply(s);
      return skins.length;
    },
    get skin() { return skin; },
    get skins() { return skins; },
    press: (names) => setSource('test', names ? new Set(names) : null),
    // 測試用：某顆鍵在畫面上的位置（dx、dy 是相對於按鍵中心、以按鍵大小為單位的偏移）
    itemPoint(name, dx = 0, dy = 0) {
      if (!rep || skin.builtin) return null;
      const it = rep.items.find((x) => (Array.isArray(x.inputs) ? x.inputs.length === 1 && x.inputs[0] === name : Object.values(x.inputs).includes(name)));
      if (!it) return null;
      const f = it.frame;
      return { x: geo.ox + (f.x + f.width * (0.5 + dx)) * geo.s, y: geo.oy + (f.y + f.height * (0.5 + dy)) * geo.s };
    },
  };
}

function esc(s) { return String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]); }
