// 口袋整個放進掌機：機身（pocket_shell.js，跟 GBA 頁同一台）圍著口袋，全部用按鍵操作。
//   收起／叫回來：機身上 L、R 中間的下箭頭／畫面下緣中間的上箭頭
//   十字鍵：有自己按鍵操作的頁（首頁、書架、遊戲、閱讀、影片播放）照它的；其他頁用一個「游標」在按鈕之間移動
//   A＝確定　B＝返回　L／R＝翻頁　START＝音樂播放／暫停　SELECT＝收起控制器　MENU＝選單（收起、回首頁）
// 要看比較大畫面的頁（閱讀、看影片、基地）預設收起控制器，改用觸控；每一頁收不收記在這台。
import { createPad, deviceHTML } from './pocket_shell.js?v=2612171247';

const OWN_KEYS = new Set(['home', 'games', 'books', 'read', 'watch']); // 這些頁自己聽方向鍵
const TOUCH_FIRST = new Set(['read', 'watch', 'base']); // 預設收起控制器
const KEY = { up: 'ArrowUp', down: 'ArrowDown', left: 'ArrowLeft', right: 'ArrowRight' };
const FOCUSABLE = 'button:not([disabled]), a[href], [data-pk-focus]';
const chevron = (d) => `<svg viewBox="0 0 40 16" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="${d}"/></svg>`;

export function mountPocketPad({ app, view, go, sfx, toast, togglePlay, toggleMini, nowPlaying }) {
  const $ = (id) => document.getElementById(id);
  const stage = document.createElement('div');
  stage.className = 'pk-stage';
  stage.id = 'pkstage';
  stage.innerHTML = deviceHTML(true);
  document.body.insertBefore(stage, app);
  const hm = document.createElement('div');
  hm.className = 'hm';
  hm.id = 'hm';
  hm.hidden = true;
  app.appendChild(hm);
  const handle = (cls, label, d, parent, before) => {
    const b = document.createElement('button');
    b.className = `pk-handle ${cls}`;
    b.type = 'button';
    b.setAttribute('aria-label', label);
    b.innerHTML = chevron(d);
    parent.insertBefore(b, before);
    return b;
  };
  const shoulders = stage.querySelector('.shoulders');
  const fold = handle('down', '收起控制器', 'M6 4l14 8 14-8', shoulders, shoulders.lastElementChild); // L、R 中間
  const unfold = handle('up', '叫出控制器', 'M6 12l14-8 14 8', document.body, null); // 畫面下緣中間
  unfold.hidden = true;

  // ---------------------------------------------- 這一頁要不要擺控制器
  const group = (v) => (v === 'player' ? 'music' : v);
  const wantKey = (v) => `mypocket.pad.${group(v)}`;
  const wanted = (v) => { const s = localStorage.getItem(wantKey(v)); return s ? s === 'on' : !TOUCH_FIRST.has(v); };
  function setWanted(on) { localStorage.setItem(wantKey(view()), on ? 'on' : 'off'); update(); }
  function update() {
    const want = wanted(view());
    const on = want && pad.fits();
    document.documentElement.classList.toggle('pk-on', on);
    pad.setShown(on);
    unfold.hidden = on || !pad.fits(); // 橫拿太矮擺不下：只用觸控
    document.documentElement.classList.toggle('pk-handle-on', !unfold.hidden);
    if (!on) clearFocus();
  }
  unfold.onclick = () => { sfx.select(); setWanted(true); };
  fold.addEventListener('pointerup', () => { sfx.back(); setWanted(false); }); // 機身擋掉 touchend（防誤觸），收不到 click
  document.addEventListener('pk-pad-toggle', () => { if (pad.fits()) setWanted(!wanted(view())); else toast('這個方向放不下控制器'); });

  // ---------------------------------------------- 游標：在按鈕之間移動（沒有自己按鍵操作的頁、對話框）
  let focusEl = null;
  const scope = () => ($('sheet').hidden ? $('view') : $('sheet'));
  const visible = (el) => {
    if (!el.isConnected || el.closest('[hidden]')) return false;
    const r = el.getBoundingClientRect();
    return r.width > 0 && r.height > 0 && getComputedStyle(el).visibility !== 'hidden';
  };
  const candidates = () => [...scope().querySelectorAll(FOCUSABLE)].filter(visible);
  // 底下的播放條另外算：上下移動不會跳進去，按 ←→（清單列左右沒東西）才過去，↑ 回原本的地方
  const miniButtons = () => ($('sheet').hidden ? [...$('mini').querySelectorAll('button')].filter(visible) : []);
  const inMini = (el) => !!el && $('mini').contains(el);
  let fromView = null; // 跳到播放條之前停在哪
  function toMini() {
    const open = miniButtons().find((b) => b.id === 'mini-open');
    if (!open) return false;
    if (focusEl && !inMini(focusEl)) fromView = focusEl;
    setFocus(open);
    return true;
  }
  function clearFocus() { focusEl?.classList.remove('pk-focus'); focusEl = null; }
  function setFocus(el, quiet) {
    if (!el) return;
    focusEl?.classList.remove('pk-focus');
    focusEl = el;
    el.classList.add('pk-focus');
    el.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    if (!quiet) sfx.move();
  }
  function startFocus() { // 先挑頁面指定的、選中的、正在播的，再挑畫面上看得到的第一個
    const cs = candidates();
    const sr = scope().getBoundingClientRect();
    const onScreen = cs.filter((c) => { const r = c.getBoundingClientRect(); return r.top >= sr.top - 1 && r.bottom <= sr.bottom + 1; });
    return cs.find((c) => c.matches('[data-pk-default]')) || onScreen.find((c) => c.matches('.on, .cur, .primary')) || onScreen[0] || cs[0];
  }
  const live = () => !!focusEl && visible(focusEl) && (scope().contains(focusEl) || miniButtons().includes(focusEl));
  function move(dir, quiet) {
    if (!live()) { setFocus(startFocus(), quiet); return true; }
    if (inMini(focusEl) && dir === 'up') { setFocus(fromView && visible(fromView) && scope().contains(fromView) ? fromView : startFocus(), quiet); return true; }
    const side = dir === 'left' || dir === 'right';
    if (side && focusEl.matches('.row') && toMini()) return true; // 清單列左右沒有別的東西
    const a = focusEl.getBoundingClientRect();
    const ax = a.left + a.width / 2, ay = a.top + a.height / 2;
    let best = null, bs = Infinity;
    for (const c of inMini(focusEl) ? miniButtons() : candidates()) {
      if (c === focusEl) continue;
      const b = c.getBoundingClientRect();
      const bx = b.left + b.width / 2, by = b.top + b.height / 2;
      const along = dir === 'right' ? bx - ax : dir === 'left' ? ax - bx : dir === 'down' ? by - ay : ay - by;
      if (along <= 2) continue;
      // 跟目前那個在另一個方向上有重疊就不算偏
      const overlap = dir === 'left' || dir === 'right' ? Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) : Math.min(a.right, b.right) - Math.max(a.left, b.left);
      const cross = overlap > 0 ? 0 : dir === 'left' || dir === 'right' ? Math.abs(by - ay) : Math.abs(bx - ax);
      const sc = along + cross * 3;
      if (sc < bs) { bs = sc; best = c; }
    }
    if (best) { setFocus(best, quiet); return true; }
    return side && !inMini(focusEl) && toMini();
  }

  // ---------------------------------------------- 按鍵 → 口袋
  const ownKeys = () => $('sheet').hidden && OWN_KEYS.has(view());
  function sendKey(key) {
    const t = document.activeElement && document.activeElement !== document.body && !document.activeElement.matches('input, textarea') ? document.activeElement : document.body;
    const e = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true });
    t.dispatchEvent(e);
    return e.defaultPrevented;
  }
  function back() {
    const own = $('sheet').hidden && [...$('view').querySelectorAll('[data-pk-back]')].find(visible);
    if (own) { own.click(); clearFocus(); return; }
    sendKey('Escape');
    clearFocus();
  }
  function pick(el) {
    const next = el.nextElementSibling || el.previousElementSibling;
    el.click();
    // 選了一首歌：那一列搬到底下的播放條，游標留在清單、接到下一首
    if (el.matches('.row.cur')) setFocus(next && visible(next) ? next : startFocus(), true);
  }
  function act(n) {
    if (n in KEY) {
      if (ownKeys()) sendKey(KEY[n]); else move(n);
    } else if (n === 'a') {
      if (ownKeys()) sendKey('Enter');
      else if (live()) pick(focusEl);
      else setFocus(startFocus());
    } else if (n === 'b') back();
    else if (n === 'l' || n === 'r') {
      const k = n === 'l' ? 'PageUp' : 'PageDown';
      if (ownKeys()) { sendKey(k); return; }
      if (sendKey(k)) return; // 這頁自己會處理（播放頁：倒轉／快轉）
      for (let i = 0; i < 5; i++) if (!move(n === 'l' ? 'up' : 'down', i > 0)) break; // 一次跳五格
    }
  }
  // 方向鍵按住會連發（跟掌機一樣）
  let rep = null;
  const stopRepeat = () => { clearTimeout(rep?.t); clearInterval(rep?.i); rep = null; };
  stage.querySelector('.f-y').dataset.in = 'y'; // 口袋裡 Y＝收合播放條（B 照樣返回；遊戲裡的 Y 不受影響）
  const pad = createPad({
    screen: app, stage, menuHost: hm,
    actions: {
      down(n) {
        if (n === 'select') { sfx.back(); setWanted(false); toast('控制器收起來了，下面的箭頭叫回來'); return false; }
        if (n === 'start') { if (nowPlaying()) { sfx.move(); togglePlay(); } else toast('還沒有播放中的歌'); return false; }
        if (n === 'y') { toggleMini(); return false; }
        if (!['up', 'down', 'left', 'right', 'a', 'b', 'l', 'r'].includes(n)) return false; // 存檔、快轉這類是遊戲用的
        act(n);
        if (n in KEY || n === 'l' || n === 'r') {
          stopRepeat();
          rep = { n, t: setTimeout(() => { rep.i = setInterval(() => act(n), 110); }, 380) };
        }
        return true;
      },
      up(n) { if (rep?.n === n) stopRepeat(); },
      menuRows: () => [
        { id: 'resume', label: '繼續' },
        ...(nowPlaying() ? [{ id: 'player', label: '播放中', note: nowPlaying() }] : []),
        { id: 'hide', label: '收起控制器', note: 'SELECT' },
        { id: 'home', label: '回首頁' },
      ],
      menuAct(row) {
        pad.menu.hide();
        if (row.id === 'hide') setWanted(false);
        else if (row.id === 'home') go('home');
        else if (row.id === 'player') go('player');
      },
      menuOpen: () => { stopRepeat(); },
      statusText: () => '',
      layoutChanged: () => {},
    },
  });
  // 轉向了：重新看擺不擺得下
  let rt;
  window.addEventListener('resize', () => { clearTimeout(rt); rt = setTimeout(update, 140); });
  update();
  return {
    pad,
    update,
    viewChanged() { clearFocus(); stopRepeat(); if (pad.menu.open) pad.menu.hide(); update(); },
    get focus() { return focusEl; },
  };
}
