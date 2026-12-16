// 口袋的機身（GBA 頁和整個口袋共用）：RG35XX SP 掌機預覽版那台（F:\RG35XXSP\tools\web_shell.html），只做直拿。
// 所有操作都走同一條路：觸控／按鍵 → 按住哪些鍵（a、b、up…、menu、quickSave…）→ 交給頁面（遊戲或口袋）或選單。
// 「螢幕」是頁面給的一個元素（遊戲頁的 #screen、口袋的 #app），機身只負責把它擺到螢幕的位置。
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
// screen：要擺進螢幕的元素；stage：裝機身的外框（會捲動也沒關係）；menuHost：選單（.hm）
// actions：down(n)／up(n)（回傳 false＝這下不算送出，放開時不用通知）、menuRows()、menuAct(row)、menuOpen()、menuClose()、
//          statusText()、layoutChanged()
export function createPad({ screen, stage, menuHost, actions }) {
  const $ = (id) => document.getElementById(id);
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
  function releaseAll() { for (const k of [...sources.keys()]) setSource(k, null); }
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

  // ------------------------------------------------ 機身上的按鍵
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

  // 擺得下嗎：只做直拿，橫拿要夠高
  function fits() {
    return window.innerHeight >= 560 || window.innerHeight >= window.innerWidth;
  }
  const place = (r) => {
    Object.assign(screen.style, { position: 'fixed', left: `${r.x}px`, top: `${r.y}px`, width: `${r.w}px`, height: `${r.h}px`, right: 'auto', bottom: 'auto', zIndex: 6 });
    screen.style.setProperty('--sw', `${r.w}px`);
  };
  function layout() {
    stage.hidden = !shown;
    if (!shown) { // 收起來：螢幕回到整個畫面
      for (const p of ['position', 'left', 'top', 'width', 'height', 'right', 'bottom', 'zIndex']) screen.style[p] = '';
      screen.style.removeProperty('--sw');
    } else {
      const r = slot.getBoundingClientRect();
      place({ x: r.left, y: r.top, w: r.width, h: r.height });
    }
    actions.layoutChanged?.();
  }
  stage.addEventListener('touchmove', (e) => { if (!e.target.closest('.screen-slot')) e.preventDefault(); }, { passive: false });
  stage.addEventListener('contextmenu', (e) => e.preventDefault());
  // 手指離開時不要變成一下「點」：按鍵可能把機身收起來，底下的頁面會被點到
  stage.addEventListener('touchend', (e) => { if (e.cancelable && !e.target.closest('.screen-slot')) e.preventDefault(); }, { passive: false });
  let rt;
  const relayout = () => { clearTimeout(rt); rt = setTimeout(layout, 120); };
  window.addEventListener('resize', relayout);
  stage.addEventListener('scroll', () => { if (shown) layout(); }, { passive: true });
  if (window.ResizeObserver) new ResizeObserver(() => { if (shown) layout(); }).observe(slot);

  // ------------------------------------------------ 選單（跟掌機一樣，用按鍵操作；也可以直接點）
  const hm = menuHost;
  const menu = {
    open: false, sel: 0, confirm: '',
    rows() { return actions.menuRows(); },
    show() { this.open = true; this.sel = 0; this.confirm = ''; releaseAll(); actions.menuOpen?.(); hm.hidden = false; this.render(); },
    hide() { this.open = false; hm.hidden = true; actions.menuClose?.(); },
    render() {
      const rows = this.rows();
      this.sel = Math.min(this.sel, rows.length - 1);
      hm.innerHTML = `<div class="hm-head"><b>選單</b><span>${esc(actions.statusText?.() || '')}</span></div>
        <div class="hm-list">${rows.map((r, i) => `<div class="hm-row${i === this.sel ? ' on' : ''}" data-i="${i}">
          <span>${esc(r.label)}${r.note ? `<small>${esc(r.note)}</small>` : ''}</span>
          ${r.cyc ? `<em><i data-d="-1">‹</i>${esc(r.value)}<i data-d="1">›</i></em>` : ''}</div>`).join('')}</div>
        <div class="hm-foot"><span>↑↓ 選　←→ 換　A 確定　B 返回</span></div>`;
      hm.querySelector('.hm-row.on')?.scrollIntoView({ block: 'nearest' });
    },
    change(row, d) {
      actions.menuChange?.(row, d);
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
    layout,
    fits,
    setShown(on) { if (on === shown) return; shown = on; releaseAll(); if (!on && menu.open) menu.hide(); layout(); },
    get shown() { return shown; },
    press: (names) => setSource('test', names ? new Set(names) : null),
  };
}

function esc(s) { return String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]); }
