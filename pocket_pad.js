// 口袋整個放進掌機：機身（pocket_shell.js，跟 GBA 頁同一套外觀）圍著口袋，全部用按鍵操作。
//   十字鍵：有自己按鍵操作的頁（首頁、書架、遊戲、閱讀、影片播放）照它的；其他頁用一個「游標」在按鈕之間移動
//   A＝確定　B＝返回　L／R＝翻頁　START＝音樂播放／暫停　SELECT＝收起控制器　MENU＝選單（外觀、顏色、收起、回首頁）
// 要看比較大畫面的頁（閱讀、看影片、基地）預設收起控制器，改用觸控；每一頁收不收記在這台。
import { createPad, deviceHTML, SKIN_HTML } from './pocket_shell.js?v=2612162119';

const OWN_KEYS = new Set(['home', 'games', 'books', 'read', 'watch']); // 這些頁自己聽方向鍵
const TOUCH_FIRST = new Set(['read', 'watch', 'base']); // 預設收起控制器
const KEY = { up: 'ArrowUp', down: 'ArrowDown', left: 'ArrowLeft', right: 'ArrowRight' };
const FOCUSABLE = 'button:not([disabled]), a[href], [data-pk-focus]';
const GAMEPAD_ICON = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6"><rect x="2.5" y="7" width="19" height="11" rx="5.5"/><path d="M7.5 10.5v4M5.5 12.5h4"/><circle cx="15.5" cy="11.5" r="1" fill="currentColor"/><circle cx="18" cy="13.5" r="1" fill="currentColor"/></svg>';

export function mountPocketPad({ app, view, go, sfx, toast, togglePlay, nowPlaying }) {
  const $ = (id) => document.getElementById(id);
  const stage = document.createElement('div');
  stage.className = 'pk-stage';
  stage.id = 'pkstage';
  stage.innerHTML = deviceHTML(true);
  document.body.insertBefore(stage, app);
  app.insertAdjacentHTML('afterend', SKIN_HTML);
  const hm = document.createElement('div');
  hm.className = 'hm';
  hm.id = 'hm';
  hm.hidden = true;
  app.appendChild(hm);
  const fab = document.createElement('button');
  fab.className = 'pk-fab';
  fab.type = 'button';
  fab.setAttribute('aria-label', '叫出控制器');
  fab.innerHTML = GAMEPAD_ICON;
  fab.hidden = true;
  document.body.appendChild(fab);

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
    fab.hidden = on || !pad.fits() || view() === 'player'; // 這個外觀橫拿擺不下：只用觸控；播放頁按鈕列自己有開關
    if (!on) clearFocus();
  }
  fab.onclick = () => { sfx.select(); setWanted(true); };
  document.addEventListener('pk-pad-toggle', () => { if (pad.fits()) setWanted(!wanted(view())); else toast('這個方向放不下控制器'); });

  // ---------------------------------------------- 游標：在按鈕之間移動（沒有自己按鍵操作的頁、對話框）
  let focusEl = null;
  const scope = () => ($('sheet').hidden ? $('view') : $('sheet'));
  const visible = (el) => {
    if (!el.isConnected || el.closest('[hidden]')) return false;
    const r = el.getBoundingClientRect();
    return r.width > 0 && r.height > 0 && getComputedStyle(el).visibility !== 'hidden';
  };
  const candidates = () => {
    const sc = scope();
    const list = [...sc.querySelectorAll(FOCUSABLE)];
    return list.filter(visible);
  };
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
  const live = () => !!focusEl && visible(focusEl) && scope().contains(focusEl);
  function move(dir, quiet) {
    if (!live()) { setFocus(startFocus(), quiet); return true; }
    const a = focusEl.getBoundingClientRect();
    const ax = a.left + a.width / 2, ay = a.top + a.height / 2;
    let best = null, bs = Infinity;
    for (const c of candidates()) {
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
    return false;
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
  function act(n) {
    if (n in KEY) {
      if (ownKeys()) sendKey(KEY[n]); else move(n);
    } else if (n === 'a') {
      if (ownKeys()) sendKey('Enter');
      else if (live()) focusEl.click();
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
  const pad = createPad({
    screen: app, stage, menuHost: hm,
    actions: {
      down(n) {
        if (n === 'select') { sfx.back(); setWanted(false); toast('控制器收起來了，右下角的鈕叫回來'); return false; }
        if (n === 'start') { if (nowPlaying()) { sfx.move(); togglePlay(); } else toast('還沒有播放中的歌'); return false; }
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
        ...pad.skinRows(),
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
  // 外觀換了、轉向了：重新看擺不擺得下
  let rt;
  window.addEventListener('resize', () => { clearTimeout(rt); rt = setTimeout(update, 140); });
  update();
  return {
    pad,
    update,
    viewChanged() { clearFocus(); stopRepeat(); if (pad.menu.open) pad.menu.hide(); update(); },
    async loadSkins() { await pad.loadSkins(); update(); },
    get focus() { return focusEl; },
  };
}
