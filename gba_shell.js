// GBA 頁的機身。外觀有兩種：
//   RG35XX SP：掌機預覽版那台（F:\RG35XXSP\tools\web_shell.html），只做直拿。
//   Delta 外觀：從 deltastyles.com 下載、家裡轉過的（tools/skin_import.py），直拿橫拿都照外觀檔排。別人的作品，圖只從家裡送。
// 所有操作都走同一條路：觸控／按鍵 → 按住哪些鍵（a、b、up…、menu、quickSave…）→ 送進遊戲或選單。
// 按 MENU 叫出選單，跟掌機一樣全部用十字鍵和 A／B 操作（也可以直接點）。
import { vault } from './vault.js?v=2612161841';

const EJS = { b: 0, select: 2, start: 3, up: 4, down: 5, left: 6, right: 7, a: 8, l: 10, r: 11 };
const STORE = 'mypocket.gbaSkin';
const RG35 = { id: 'rg35', family: 'RG35XX SP', variant: '', builtin: true };
const emu = () => window.EJS_emulator;
const started = () => !!emu()?.started;

export function createShell({ actions }) {
  const $ = (id) => document.getElementById(id);
  const screen = $('screen');
  let skins = [RG35];
  let skin = RG35;
  let rep = null; // 目前用的版面（外觀檔的直或橫）
  let orient = '';
  let geo = { s: 1, ox: 0, oy: 0 };
  let ff = false; // 快轉（切換式）

  // ------------------------------------------------ 按鍵：每個來源（一根手指、鍵盤）各自記著按住哪些
  const sources = new Map();
  let held = new Set();
  const toGame = new Set(); // 送進遊戲、還沒放開的
  function setSource(key, names) {
    if (names && names.size) sources.set(key, names); else sources.delete(key);
    const now = new Set();
    for (const s of sources.values()) for (const n of s) now.add(n);
    for (const n of now) if (!held.has(n)) down(n);
    for (const n of held) if (!now.has(n)) up(n);
    held = now;
  }
  function down(n) {
    if (navigator.vibrate) navigator.vibrate(8);
    if (!started()) { document.querySelector('.ejs_start_button')?.click(); return; } // 還沒開始：按什麼都先開遊戲
    if (menu.open) { menu.key(n); return; }
    if (n === 'menu') { menu.show(); return; }
    if (n in EJS) { emu().gameManager.simulateInput(0, EJS[n], 1); toGame.add(n); return; }
    if (n === 'quickSave') actions.quickSave();
    else if (n === 'quickLoad') actions.quickLoad();
    else if (n === 'fastForward') { emu().gameManager.toggleFastForward(1); toGame.add(n); }
    else if (n === 'toggleFastForward') setFF(!ff);
  }
  function up(n) {
    if (!toGame.delete(n)) return;
    if (n in EJS) emu()?.gameManager.simulateInput(0, EJS[n], 0);
    else if (n === 'fastForward') emu()?.gameManager.toggleFastForward(ff ? 1 : 0);
  }
  function setFF(on) {
    ff = on;
    if (started()) emu().gameManager.toggleFastForward(on ? 1 : 0);
    actions.toast(on ? '快轉：開' : '快轉：關');
  }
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
  document.querySelectorAll('.device .k[data-in]').forEach((el) => {
    const names = new Set(el.dataset.in.split(' '));
    const ids = new Set();
    el.addEventListener('pointerdown', (e) => { e.preventDefault(); el.setPointerCapture(e.pointerId); ids.add(e.pointerId); el.classList.add('on'); setSource(`p${e.pointerId}`, names); });
    const end = (e) => { if (!ids.delete(e.pointerId)) return; if (!ids.size) el.classList.remove('on'); setSource(`p${e.pointerId}`, null); };
    el.addEventListener('pointerup', end); el.addEventListener('pointercancel', end); el.addEventListener('lostpointercapture', end);
  });
  {
    const dpad = $('dpad'), dirs = [...dpad.querySelectorAll('.dir')];
    const MAP = { up: 'up', down: 'down', left: 'left', right: 'right' };
    let pid = null, cur = null;
    const paint = () => dirs.forEach((d) => d.classList.toggle('on', !!cur?.has(d.dataset.d)));
    const at = (e) => { const r = dpad.getBoundingClientRect(); return dirNames(MAP, e.clientX - r.left - r.width / 2, e.clientY - r.top - r.height / 2, r.width, cur); };
    dpad.addEventListener('pointerdown', (e) => { e.preventDefault(); if (pid !== null) return; pid = e.pointerId; dpad.setPointerCapture(pid); cur = at(e); paint(); setSource('dpad', cur); });
    dpad.addEventListener('pointermove', (e) => { if (e.pointerId !== pid) return; cur = at(e); paint(); setSource('dpad', cur); });
    const end = (e) => { if (e.pointerId !== pid) return; pid = null; cur = null; paint(); setSource('dpad', null); };
    dpad.addEventListener('pointerup', end); dpad.addEventListener('pointercancel', end); dpad.addEventListener('lostpointercapture', end);
  }

  // ------------------------------------------------ Delta 外觀
  const skinEl = $('skin'), img = $('skinimg'), touch = $('skintouch'), glowCv = $('skinglow');
  const glowCtx = glowCv.getContext('2d');
  let glowT = 0;
  (function glowLoop(t) { // 一秒約 20 次，把遊戲畫面抄到小畫布上
    requestAnimationFrame(glowLoop);
    if (skin.builtin || glowCv.hidden || t - glowT < 50) return;
    glowT = t;
    const c = screen.querySelector('#game canvas');
    if (c && c.width) try { glowCtx.drawImage(c, 0, 0, glowCv.width, glowCv.height); } catch { /* 還沒畫 */ }
  })(0);
  function layout() {
    if (skin.builtin) return;
    const vw = window.innerWidth, vh = window.innerHeight, land = vw > vh;
    const o = land && skin.landscape ? 'landscape' : skin.portrait ? 'portrait' : 'landscape';
    rep = skin[o];
    const s = Math.min(vw / rep.w, vh / rep.h);
    const W = rep.w * s, H = rep.h * s;
    geo = { s, ox: (vw - W) / 2, oy: land ? (vh - H) / 2 : vh - H }; // 直拿靠下：按鍵在拇指那邊
    if (orient !== `${skin.id}/${o}`) { orient = `${skin.id}/${o}`; img.src = vault.media(`/m/skin/${skin.id}/${o}.webp`); }
    Object.assign(img.style, { left: `${geo.ox}px`, top: `${geo.oy}px`, width: `${W}px`, height: `${H}px` });
    const f = rep.screen;
    Object.assign(screen.style, { left: `${geo.ox + f.x * s}px`, top: `${geo.oy + f.y * s}px`, width: `${f.width * s}px`, height: `${f.height * s}px` });
    document.body.style.background = skinEl.style.background = rep.bg;
    // 氛圍光（Solo Plastic 那種）：同一個畫面縮小、模糊、加飽和，墊在螢幕後面
    const g = rep.glow?.[0];
    glowCv.hidden = !g;
    if (g) {
      // 只留在機身圖範圍內；模糊半徑是「點」，外觀座標若是 3 倍像素就要乘回去
      Object.assign($('skinclip').style, { left: `${geo.ox}px`, top: `${geo.oy}px`, width: `${W}px`, height: `${H}px` });
      Object.assign(glowCv.style, { left: `${g.frame.x * s}px`, top: `${g.frame.y * s}px`, width: `${g.frame.width * s}px`, height: `${g.frame.height * s}px`,
        filter: `blur(${g.blur * s * (rep.w > 1000 ? 3 : 1)}px) saturate(${g.saturate})` });
    }
    screen.style.setProperty('--sw', `${f.width * s}px`);
    emu()?.handleResize?.();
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
  function inScreen(e) {
    const r = screen.getBoundingClientRect();
    return e.clientX >= r.left && e.clientX <= r.right && e.clientY >= r.top && e.clientY <= r.bottom;
  }
  touch.addEventListener('pointerdown', (e) => {
    e.preventDefault();
    if (menu.open && inScreen(e)) { menu.tap(e); return; } // 選單開著：點螢幕上的選項
    if (!started() && inScreen(e)) { document.querySelector('.ejs_start_button')?.click(); return; }
    touch.setPointerCapture(e.pointerId);
    const f = namesAt(e);
    fingers.set(e.pointerId, f);
    setSource(`p${e.pointerId}`, f.names);
  });
  touch.addEventListener('pointermove', (e) => {
    const prev = fingers.get(e.pointerId);
    if (!prev) return;
    const f = namesAt(e, prev); // 手指滑到別顆就換按那顆（Delta 也是這樣）
    fingers.set(e.pointerId, f);
    setSource(`p${e.pointerId}`, f.names);
  });
  const lift = (e) => { if (fingers.delete(e.pointerId)) setSource(`p${e.pointerId}`, null); };
  touch.addEventListener('pointerup', lift); touch.addEventListener('pointercancel', lift); touch.addEventListener('lostpointercapture', lift);

  function apply(next) {
    skin = next;
    localStorage.setItem(STORE, skin.id);
    for (const k of [...sources.keys()]) setSource(k, null); // 換外觀前全部放開
    fingers.clear();
    if (skin.builtin) {
      $('rgscreen').appendChild(screen);
      screen.removeAttribute('style');
      skinEl.hidden = true; $('top').hidden = $('stage').hidden = false;
      document.body.style.background = '';
      orient = '';
      emu()?.handleResize?.();
    } else {
      skinEl.appendChild(screen);
      skinEl.hidden = false; $('top').hidden = $('stage').hidden = true;
      layout();
    }
    if (menu.open) menu.render();
  }
  let rt;
  window.addEventListener('resize', () => { clearTimeout(rt); rt = setTimeout(layout, 120); });

  // ------------------------------------------------ 選單（跟掌機一樣，用按鍵操作）
  const hm = $('hm');
  const families = () => [...new Set(skins.map((x) => x.family))];
  const variants = () => skins.filter((x) => x.family === skin.family);
  function cycle(list, cur, d) { const i = list.indexOf(cur); return list[(i + d + list.length) % list.length]; }
  const menu = {
    open: false, sel: 0, confirm: '',
    rows() {
      const r = [
        { id: 'resume', label: '繼續遊戲' },
        { id: 'save', label: '即時存檔', note: '存回家' },
        { id: 'load', label: '讀取即時存檔' },
        { id: 'skin', label: '外觀', value: skin.family, cyc: true },
      ];
      if (variants().length > 1) r.push({ id: 'color', label: '顏色', value: skin.variant, cyc: true });
      r.push({ id: 'ff', label: '快轉', value: ff ? '開' : '關', cyc: true });
      r.push({ id: 'restart', label: this.confirm === 'restart' ? '再按一次 A 重新開始' : '重新開始' });
      r.push({ id: 'exit', label: '回遊戲清單' });
      return r;
    },
    show() { this.open = true; this.sel = 0; this.confirm = ''; emu()?.pause?.(); hm.hidden = false; this.render(); },
    hide() { this.open = false; hm.hidden = true; if (started()) { emu()?.play?.(); emu().gameManager.toggleFastForward(ff ? 1 : 0); } },
    render() {
      const rows = this.rows();
      this.sel = Math.min(this.sel, rows.length - 1);
      const credit = skin.builtin ? '' : `<i>外觀：${esc(skin.family)}${skin.author ? ` by ${esc(skin.author)}` : ''}</i>`;
      hm.innerHTML = `<div class="hm-head"><b>選單</b><span>${esc(actions.statusText())}</span></div>
        <div class="hm-list">${rows.map((r, i) => `<div class="hm-row${i === this.sel ? ' on' : ''}" data-i="${i}">
          <span>${esc(r.label)}${r.note ? `<small>${esc(r.note)}</small>` : ''}</span>
          ${r.cyc ? `<em><i data-d="-1">‹</i>${esc(r.value)}<i data-d="1">›</i></em>` : ''}</div>`).join('')}</div>
        <div class="hm-foot"><span>↑↓ 選　←→ 換　A 確定　B 返回</span>${credit}</div>`;
      hm.querySelector('.hm-row.on')?.scrollIntoView({ block: 'nearest' });
    },
    change(row, d) {
      if (row.id === 'skin') { const fam = cycle(families(), skin.family, d); apply(skins.find((x) => x.family === fam)); }
      else if (row.id === 'color') apply(cycle(variants(), skin, d));
      else if (row.id === 'ff') { ff = !ff; } // 選單關掉、遊戲繼續時才生效
      this.render();
    },
    act(row) {
      if (row.cyc) { this.change(row, 1); return; }
      if (row.id !== 'restart') this.confirm = '';
      if (row.id === 'resume') this.hide();
      else if (row.id === 'save') { this.hide(); actions.quickSave(); }
      else if (row.id === 'load') { this.hide(); actions.quickLoad(); }
      else if (row.id === 'restart') {
        if (this.confirm !== 'restart') { this.confirm = 'restart'; this.render(); return; }
        this.hide(); emu()?.gameManager.restart(); actions.toast('重新開始');
      } else if (row.id === 'exit') { this.hide(); actions.exit(); }
    },
    key(n) {
      const rows = this.rows();
      if (n === 'up' || n === 'down') { this.sel = (this.sel + (n === 'up' ? -1 : 1) + rows.length) % rows.length; this.confirm = ''; this.render(); }
      else if (n === 'left' || n === 'right') { if (rows[this.sel].cyc) this.change(rows[this.sel], n === 'left' ? -1 : 1); }
      else if (n === 'a' || n === 'start') this.act(rows[this.sel]);
      else if (n === 'b' || n === 'menu') { if (this.confirm) { this.confirm = ''; this.render(); } else this.close(); }
    },
    close() { this.hide(); },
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
  hm.addEventListener('pointerdown', (e) => { e.preventDefault(); menu.tap(e); }); // RG35XX SP 機身時螢幕上沒有觸控層
  hm.addEventListener('pointerup', (e) => e.stopPropagation());
  // 鍵盤：選單開著時方向鍵／Enter／Esc 操作選單；平常按 Esc 叫出選單
  const KEYS = { ArrowUp: 'up', ArrowDown: 'down', ArrowLeft: 'left', ArrowRight: 'right', Enter: 'a', ' ': 'a', Escape: 'b', Backspace: 'b' };
  window.addEventListener('keydown', (e) => {
    if (!menu.open) { if (e.key === 'Escape' && started()) { e.preventDefault(); e.stopPropagation(); menu.show(); } return; }
    if (!KEYS[e.key]) return;
    e.preventDefault(); e.stopPropagation();
    if (!e.repeat || KEYS[e.key] !== 'a') menu.key(KEYS[e.key]);
  }, true);
  window.addEventListener('keyup', (e) => { if (menu.open && KEYS[e.key]) e.stopPropagation(); }, true);
  for (const el of [$('stage'), skinEl]) {
    el.addEventListener('touchmove', (e) => { if (!e.target.closest('#game')) e.preventDefault(); }, { passive: false });
    el.addEventListener('contextmenu', (e) => e.preventDefault());
  }

  return {
    menu,
    apply,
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
    // 測試用：某顆鍵在螢幕上的位置（dx、dy 是相對於按鍵中心、以按鍵大小為單位的偏移）
    itemPoint(name, dx = 0, dy = 0) {
      if (!rep) return null;
      const it = rep.items.find((x) => (Array.isArray(x.inputs) ? x.inputs.length === 1 && x.inputs[0] === name : Object.values(x.inputs).includes(name)));
      if (!it) return null;
      const f = it.frame;
      return { x: geo.ox + (f.x + f.width * (0.5 + dx)) * geo.s, y: geo.oy + (f.y + f.height * (0.5 + dy)) * geo.s };
    },
  };
}

function esc(s) { return String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]); }
