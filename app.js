// 口袋門面外殼：換頁（網址 # 的 v＝畫面）、最下面一列（返回、分頁）、播放條、連線提示。
// 整個門面是單頁：離開音樂頁歌不能停，所以只有進遊戲（play.html）才整頁跳轉。
import { $, toast, go, goBack, setNav, hashParams, closeSheet, sheetOpen } from './ui.js?v=2612230933';
import './no_zoom.js?v=2612230933';
import { sfx } from './sfx.js?v=2612230933';
import { vault, startPing } from './vault.js?v=2612230933';
import { player } from './player.js?v=2612230933';
import { crate } from './crate.js?v=2612230933';
import { library } from './library.js?v=2612230933';
import { saves } from './saves.js?v=2612230933';
import { covers } from './covers.js?v=2612230933';
import { particles } from './particles.js?v=2612230933';
import { trail } from './diag.js?v=2612230933';
import { ICON } from './icons.js?v=2612230933';
import * as home from './home.js?v=2612230933';
import * as music from './music.js?v=2612230933';
import * as games from './games.js?v=2612230933';
import * as settings from './settings.js?v=2612230933';
import * as books from './books.js?v=2612230933';
import * as reader from './reader.js?v=2612230933';
import * as videos from './videos.js?v=2612230933';

// mount(el, {slot, params, first}) 回傳離開時要叫的函式，或 {update(params), unmount}：同一頁只換參數時叫 update，不重畫
const VIEWS = {
  home: { title: '口袋', mount: home.mount },
  music: { title: '音樂', parent: 'home', mount: music.mountList },
  player: { title: '播放中', parent: 'music', mount: music.mountPlayer },
  games: { title: 'GBA', parent: 'home', mount: games.mount },
  books: { title: '電子書', parent: 'home', mount: books.mount },
  read: { title: '閱讀', parent: 'books', mount: reader.mount },
  videos: { title: '影片', parent: 'home', mount: videos.mountList },
  watch: { title: '播放影片', parent: 'videos', mount: videos.mountPlayer },
  base: { title: '基地', parent: 'home', mount: mountBase },
  settings: { title: '設定', parent: 'home', mount: settings.mount },
};
const FULL = ['read', 'watch']; // 滿版：自己有返回，不放下面那列
const VER = new URL(import.meta.url).searchParams.get('v') || '';

// 基地：放在 iframe 裡（base/，說明在它的 index.html）。分頁放最下面，返回先收裡面開著的操作卡
function mountBase(el, { slot }) {
  const hk = hashParams().get('hk');
  el.innerHTML = `<iframe class="base-frame" src="base/index.html?v=${VER}${hk ? `#k=${encodeURIComponent(hk)}` : ''}" title="基地"></iframe>`;
  const frame = el.firstChild, KEEP = 'smarthome.view';
  slot.innerHTML = [['home', '居家', 'house'], ['radar', '雷達', 'radar']].map(([k, nm, ic]) => `<button class="tab" data-tab="${k}" type="button">${ICON[ic]}<span>${nm}</span></button>`).join('');
  const paint = (k) => slot.querySelectorAll('.tab').forEach((b) => b.classList.toggle('on', b.dataset.tab === k));
  paint(localStorage.getItem(KEEP) === 'radar' ? 'radar' : 'home');
  slot.onclick = (e) => {
    const k = e.target.closest('.tab')?.dataset.tab;
    if (!k) return;
    sfx.move();
    paint(k);
    localStorage.setItem(KEEP, k); // 裡面還沒載好也沒關係，它一開就會讀這個
    frame.contentWindow.base?.back();
    frame.contentWindow.base?.setView(k);
  };
  frame.addEventListener('view', (e) => paint(e.detail)); // 裡面用鍵盤換了畫面
  frame.addEventListener('leave', back);
  particles.scene('dust', () => ({ gain: 0.5, tint: 0.1 }));
  return { unmount() {}, back: () => !!frame.contentWindow.base?.back() };
}

// ---------- 換頁 ----------
let now = null; // {name, api, hash}
let firstHome = true;
function render(opt = {}) {
  const p = hashParams();
  const name = VIEWS[p.get('v')] ? p.get('v') : 'home';
  if (now && now.hash === location.hash) return; // popstate 和 hashchange 會各來一次
  if (sheetOpen()) closeSheet();
  const app = $('app'), el = $('view'), slot = $('slot');
  if (now?.name === name && now.api?.update) { now.hash = location.hash; now.api.update(p); renderMini(); return; }
  const was = now?.name;
  if (now) { try { (now.api?.unmount || now.api)?.(); } catch (e) { console.error(e); } }
  now = { name, api: null, hash: location.hash };
  app.dataset.view = name;
  app.classList.toggle('full', FULL.includes(name));
  document.title = name === 'home' ? '口袋' : `${VIEWS[name].title}－口袋`;
  el.innerHTML = '';
  slot.innerHTML = '';
  slot.onclick = null;
  $('back').hidden = name === 'home';
  renderMini();
  const mine = now;
  const api = VIEWS[name].mount(el, { slot, params: p, first: firstHome });
  if (now !== mine) return; // 掛上去的途中又換頁了
  mine.api = api;
  app.classList.toggle('has-slot', !!slot.firstChild);
  if (name === 'home') firstHome = false;
  renderMini();
  particles.relayout(); // 要在換頁動畫開始之前量位置，不然量到的是縮小中的畫面
  if (was && !matchMedia('(prefers-reduced-motion: reduce)').matches) { // 從首頁進來：從那顆圖示長出來；其他：淡入
    const r = opt.from, v = el.getBoundingClientRect();
    const start = r ? `translate(${(r.left + r.width / 2 - v.left - v.width / 2).toFixed(0)}px,${(r.top + r.height / 2 - v.top - v.height / 2).toFixed(0)}px) scale(.16)` : name === 'home' ? 'scale(1.06)' : 'translateY(10px)';
    el.animate([{ transform: start, opacity: 0 }, { transform: 'none', opacity: 1 }], { duration: r ? 230 : 160, easing: 'cubic-bezier(.2,.8,.25,1)' });
  }
  if (name === 'music' || name === 'player') library.load('music');
}
setNav(render);
window.addEventListener('popstate', () => render());
window.addEventListener('hashchange', () => render());

const back = () => { if (!now?.api?.back?.()) goBack(VIEWS[now?.name]?.parent || 'home'); };
$('back').innerHTML = ICON.back;
$('back').onclick = () => { sfx.back(); back(); };
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && !sheetOpen() && now?.name !== 'home' && !e.target.closest('input')) { sfx.back(); back(); }
});

// 哪一手拿：返回和收合的唱片放在拇指那一邊（設定裡換）
export function applyHand() { $('app').dataset.hand = localStorage.getItem('mypocket.hand') === 'right' ? 'right' : 'left'; }
applyHand();
window.addEventListener('mypocket:hand', applyHand);

// ---------- 連線：平常不出現，連不到家裡或沒有鑰匙才在最上面冒出來 ----------
let linkT = 0;
function renderLink() {
  // 隧道斷個幾秒會自己接上，不用說；超過八秒才冒出來
  const wait = vault.online === false ? vault.downAt + 8000 - Date.now() : 0;
  clearTimeout(linkT);
  if (wait > 0) linkT = setTimeout(renderLink, wait + 50);
  const msg = !vault.key ? '還沒有鑰匙，點這裡貼上' : vault.online === false && wait <= 0 ? '連不到家裡，點這裡重試' : '';
  $('link').hidden = !msg;
  $('link').textContent = msg;
}
$('link').onclick = async () => {
  sfx.move();
  if (!vault.key) { go('settings'); return; }
  $('link').textContent = '重新連線中…';
  await vault.refreshOrigin();
  if (!await vault.ping()) toast('還是連不到，家裡的電腦可能關機了', true);
  renderLink();
};
let wasOnline = null;
vault.onChange(() => {
  renderLink();
  if (vault.online && wasOnline !== true) { // 一連上就把清單、票備好
    vault.ensureTicket().catch(() => {});
    ['music', 'games', 'books', 'videos'].forEach((k) => library.load(k));
    sendTrail();
  }
  wasOnline = vault.online;
});

// ---------- 播放條 ----------
// 三種樣子：bar＝整條、disc＝收合成一張黑膠＋播放小方塊、none＝不出現。首頁只放黑膠，而且這次有播過才放
let miniMin = localStorage.getItem('mypocket.miniMin') === '1';
function renderMini() {
  const t = player.current, v = now?.name || 'home';
  const look = !t || v === 'player' || FULL.includes(v) ? 'none' : v === 'home' ? (player.touched ? 'disc' : 'none') : miniMin ? 'disc' : 'bar';
  const app = $('app');
  if (app.dataset.mini !== look) { app.dataset.mini = look; particles.relayout(); }
  $('mini').hidden = look === 'none';
  $('mini').classList.toggle('min', look === 'disc');
  $('mini').classList.toggle('playing', player.playing);
  $('mini-open').setAttribute('aria-label', look === 'disc' ? (v === 'home' ? '開啟播放頁' : '展開播放條') : '開啟播放頁');
  if (!t) return;
  $('mini-title').textContent = t.title;
  $('mini-artist').textContent = t.artist;
  const c = $('mini-cover');
  if (t.coverId) { c.dataset.cv = `${t.coverId}@96`; covers.paint(c); } else { delete c.dataset.cv; c.style.backgroundImage = ''; }
  $('mini-play').innerHTML = player.playing ? ICON.pause : ICON.play;
  $('mini-play').setAttribute('aria-label', player.playing ? '暫停' : '播放');
}
$('mini-open').onclick = () => {
  if (miniMin && now?.name !== 'home') { sfx.move(); setMiniMin(false); return; }
  sfx.select(); go('player');
};
$('mini-fold').onclick = () => { sfx.back(); setMiniMin(true); };
function setMiniMin(on) {
  miniMin = on;
  localStorage.setItem('mypocket.miniMin', on ? '1' : '');
  if (on && !localStorage.getItem('mypocket.miniHint')) { localStorage.setItem('mypocket.miniHint', '1'); toast('點唱片展開'); }
  renderMini();
}
// 播放條上：往左右滑＝換歌、往下滑＝收合、往上滑＝打開播放頁
let swipe = null, swiped = false;
$('mini').addEventListener('pointerdown', (e) => { swiped = false; swipe = { x: e.clientX, y: e.clientY }; });
$('mini').addEventListener('pointermove', (e) => {
  if (!swipe || miniMin) return;
  const dx = e.clientX - swipe.x, dy = e.clientY - swipe.y;
  if (Math.abs(dx) < 46 && Math.abs(dy) < 26) return;
  swipe = null; swiped = true;
  if (Math.abs(dx) > Math.abs(dy)) { sfx.move(); if (dx < 0) player.next(); else player.prev(); }
  else if (dy > 0) { sfx.back(); setMiniMin(true); } else { sfx.select(); go('player'); }
});
for (const ev of ['pointerup', 'pointercancel']) $('mini').addEventListener(ev, () => { swipe = null; });
$('mini').addEventListener('click', (e) => { if (swiped) { swiped = false; e.stopPropagation(); e.preventDefault(); } }, true); // 滑完那一下不算點
$('mini-play').onclick = () => { sfx.move(); player.toggle(); };
$('mini-next').innerHTML = ICON.next;
$('mini-next').onclick = () => { sfx.move(); player.next(); };
player.on((w) => {
  if (w === 'track' || w === 'state' || w === 'library') renderMini();
  if (w === 'time') {
    const a = player.audio;
    $('mini-prog').style.transform = `scaleX(${a.duration ? (a.currentTime / a.duration).toFixed(4) : 0})`;
  }
  if (w === 'blocked') toast('點一下播放鍵開始播放');
  if (w === 'error') toast('這首播不了，可能家裡離線', true);
});

// 曲庫：先整理唱片架，再給播放器
function shelve() { if (library.music) { crate.refresh(); player.setLibrary(library.music.tracks); } }
library.on((k) => { if (k === 'music') shelve(); });
// 遊戲存檔：離線玩的、離開時還沒傳完的，拿到遊戲清單（＝連得上家裡）就在背景補傳
library.on(async (k) => {
  if (k !== 'games' || !vault.online) return;
  saves.wide = !!library.games?.games[0]?.saves;
  if (await saves.flush()) library.load('games');
});

// ---------- 從遊戲頁回來 ----------
// 遊戲頁退回來之後還凍在「下一頁」裡佔著記憶體：多記一筆再退回來，瀏覽器就會把它丟掉
function dropGame() {
  if (sessionStorage.getItem('mypocket.played') !== '1') return;
  sessionStorage.removeItem('mypocket.played');
  history.pushState(history.state, '', location.href);
  history.back();
}
dropGame();
window.addEventListener('pageshow', (e) => { if (e.persisted) { dropGame(); sendTrail(); } });

// 遊戲的足跡帶回家（有新的才送）
async function sendTrail() {
  const t = trail(), last = String(t.at(-1)?.[0] || '');
  if (!last || !vault.key || vault.online === false || localStorage.getItem('mypocket.diagSent') === last) return;
  try {
    const home = await vault.api('/api/state');
    await vault.api('/api/state', { method: 'PUT', body: { ...(home.data || {}), diag: t } });
    localStorage.setItem('mypocket.diagSent', last);
  } catch { /* 下次再送 */ }
}

// ---------- 開機 ----------
player.restoreLocal();
shelve();
player.mediaSession();
renderLink();
particles.mount($('sky'));
render();
if (vault.key) {
  startPing();
  vault.ensureTicket().then(() => { renderMini(); player.mediaSession(); }).catch(() => {});
  library.load('music').then(() => player.restoreHome());
}

// 首頁會被瀏覽器暫存（GitHub Pages 給 10 分鐘，iPhone 重開分頁常拿舊的）：
// 開啟、回到畫面時跳過暫存問一次最新版號，不一樣就換新的。正在播歌不打斷；同一版只試一次。
async function checkUpdate() {
  if (document.visibilityState !== 'visible' || player.playing || now?.name === 'watch') return;
  try {
    const html = await (await fetch('./index.html', { cache: 'no-store' })).text();
    const next = html.match(/app\.js\?v=(\d+)/)?.[1];
    if (!next || next === VER || player.playing || sessionStorage.getItem('mypocket.updated') === next) return;
    sessionStorage.setItem('mypocket.updated', next);
    location.replace(`${location.pathname}?u=${next}${location.hash}`);
  } catch { /* 沒網路就照舊版用 */ }
}
checkUpdate();
document.addEventListener('visibilitychange', checkUpdate);
window.addEventListener('pageshow', (e) => { if (e.persisted) checkUpdate(); });

window.__pocket = { player, crate, particles, library, vault, go }; // 測試用
// ?selftest：自動測音樂流程（cairn/PLAN.md 階段 2 驗收）
if (new URLSearchParams(location.search).has('selftest')) import('./selftest.js?v=2612230933').then((m) => m.run());
