// 口袋門面外殼：換頁（網址 # 的 v＝畫面）、頂列連線狀態、底部播放中、鑰匙。
// 整個門面是單頁：離開音樂頁歌不能停，所以只有進遊戲（play.html）才整頁跳轉。
import { $, esc, toast, go, hashParams, wait } from './ui.js?v=2612171150';
import './no_zoom.js?v=2612171150';
import { sfx } from './sfx.js?v=2612171150';
import { vault, startPing } from './vault.js?v=2612171150';
import { player } from './player.js?v=2612171150';
import { library } from './library.js?v=2612171150';
import * as home from './home.js?v=2612171150';
import * as music from './music.js?v=2612171150';
import * as games from './games.js?v=2612171150';
import * as settings from './settings.js?v=2612171150';
import * as books from './books.js?v=2612171150';
import * as reader from './reader.js?v=2612171150';
import * as videos from './videos.js?v=2612171150';
import { mountPocketPad } from './pocket_pad.js?v=2612171150';

const VIEWS = {
  home: { title: '口袋', mount: (el, o) => home.mount(el, o) },
  music: { title: '音樂', parent: 'home', mount: (el) => music.mountList(el) },
  player: { title: '播放中', parent: 'music', mount: (el) => music.mountPlayer(el) },
  games: { title: 'GBA', parent: 'home', mount: (el) => games.mount(el) },
  books: { title: '電子書', parent: 'home', mount: (el) => books.mount(el) },
  read: { title: '閱讀', parent: 'books', mount: (el) => reader.mount(el) },
  videos: { title: '影片', parent: 'home', mount: (el) => videos.mountList(el) },
  watch: { title: '播放影片', parent: 'videos', mount: (el) => videos.mountPlayer(el) },
  base: { title: '基地', parent: 'home', mount: mountBase },
  settings: { title: '設定', parent: 'home', mount: (el) => settings.mount(el) },
};

// 基地：SmartHome 門面原樣搬進 base/，放在 iframe 裡（cairn/PLAN.md 階段 4）
function mountBase(el) {
  const hk = hashParams().get('hk');
  el.innerHTML = `<iframe class="base-frame" src="base/index.html?v=1${hk ? `#k=${encodeURIComponent(hk)}` : ''}" title="基地" allow="geolocation"></iframe>`;
  return () => {};
}

// 整個口袋收進掌機（跟 GBA 頁同一台），全部用按鍵操作；閱讀、影片這類可以收起控制器改用觸控
let pocket = null;
let unmount = null;
let firstHome = true;
function render() {
  const v = VIEWS[hashParams().get('v')] ? hashParams().get('v') : 'home';
  const app = $('app');
  if (unmount) { try { unmount(); } catch (e) { console.error(e); } unmount = null; }
  app.dataset.view = v;
  $('title').innerHTML = v === 'home' ? '<span class="code">MY/POCKET</span><b>口袋</b>' : `<b>${esc(VIEWS[v].title)}</b>`;
  const el = $('view');
  el.innerHTML = '';
  unmount = VIEWS[v].mount(el, { first: firstHome }) || null;
  if (v === 'home') firstHome = false;
  if (sessionStorage.getItem('mypocket.flash')) { // 從首頁衝進來：白光退掉
    sessionStorage.removeItem('mypocket.flash');
    const wo = document.createElement('div');
    wo.className = 'whiteout';
    wo.style.opacity = '.9';
    el.appendChild(wo);
    wo.animate([{ opacity: 0.9 }, { opacity: 0 }], { duration: 280, easing: 'ease-out', fill: 'forwards' });
    wait(300).then(() => wo.remove());
  }
  renderMini();
  if (v === 'music' || v === 'player') library.load('music');
  pocket?.viewChanged();
}
window.addEventListener('hashchange', render);

$('back').onclick = () => {
  sfx.back();
  const v = hashParams().get('v') || 'home';
  go(VIEWS[v]?.parent || 'home');
};
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && $('sheet').hidden && !e.target.closest('input')) {
    const v = hashParams().get('v');
    if (v && v !== 'home') { sfx.back(); go(VIEWS[v]?.parent || 'home'); }
  }
});

// ---------- 頂列：家裡在不在線 ----------
function renderLink() {
  const l = $('link');
  if (!vault.key) { l.dataset.state = 'off'; $('link-text').textContent = '沒有鑰匙'; return; }
  if (vault.online == null) { l.dataset.state = 'wait'; $('link-text').textContent = '連線中'; return; }
  l.dataset.state = vault.online ? 'on' : 'off';
  $('link-text').textContent = vault.online ? '家裡在線' : '家裡離線';
}
let wasOnline = null;
vault.onChange(() => {
  renderLink();
  if (vault.online && wasOnline !== true) { // 一連上就把清單、票備好
    vault.ensureTicket().catch(() => {});
    library.load('music');
    library.load('games');
    library.load('books');
    library.load('videos');
  }
  wasOnline = vault.online;
});

// ---------- 底部：播放中 ----------
let miniMin = localStorage.getItem('mypocket.miniMin') === '1';
function renderMini() {
  const t = player.current;
  const v = $('app').dataset.view;
  const show = !!t && !['player', 'base', 'read', 'watch'].includes(v);
  const min = show && miniMin;
  $('mini').hidden = !show;
  $('mini').classList.toggle('min', min);
  $('mini').classList.toggle('playing', player.playing);
  $('app').classList.toggle('no-mini', !show || min); // 收合成唱片就不用替播放條留位置
  $('app').classList.toggle('mini-min', min);
  $('mini-open').setAttribute('aria-label', min ? '展開播放條' : '開啟播放頁');
  if (!t) return;
  $('mini-title').textContent = t.title;
  $('mini-artist').textContent = t.artist;
  $('mini-cover').style.backgroundImage = t.coverId && vault.ticketNow() ? `url('${vault.cover(t.coverId, 96)}')` : '';
  $('mini-play').innerHTML = player.playing ? '<i class="ico-pause"></i>' : '<i class="ico-play"></i>';
  $('mini-play').setAttribute('aria-label', player.playing ? '暫停' : '播放');
}
$('mini-open').onclick = () => { if (miniMin) { sfx.move(); setMiniMin(false); return; } sfx.select(); go('player'); };
// 收合：播放條 ↔ 右下角的黑膠＋播放小方塊（記住上次的樣子）
$('mini-fold').onclick = () => { sfx.back(); setMiniMin(true); };
function setMiniMin(on) {
  miniMin = on;
  localStorage.setItem('mypocket.miniMin', on ? '1' : '');
  if (on && !localStorage.getItem('mypocket.miniHint')) { localStorage.setItem('mypocket.miniHint', '1'); toast('點唱片展開'); }
  renderMini();
}
// 往右滑也能收起
let swipe = null, swiped = false;
$('mini').addEventListener('pointerdown', (e) => { swiped = false; swipe = { x: e.clientX, y: e.clientY }; });
$('mini').addEventListener('pointermove', (e) => {
  if (!swipe || miniMin || e.clientX - swipe.x < 50 || Math.abs(e.clientY - swipe.y) > 40) return;
  swipe = null; swiped = true; sfx.back(); setMiniMin(true);
});
for (const ev of ['pointerup', 'pointercancel']) $('mini').addEventListener(ev, () => { swipe = null; });
$('mini').addEventListener('click', (e) => { if (swiped) { swiped = false; e.stopPropagation(); e.preventDefault(); } }, true); // 滑完那一下不算點
$('mini-play').onclick = () => { sfx.move(); player.toggle(); };
$('mini-next').innerHTML = '<i class="ico-next"></i>';
$('mini-next').onclick = () => { sfx.move(); player.next(); };
player.on((w) => {
  if (w === 'track' || w === 'state' || w === 'library') renderMini();
  if (w === 'time') {
    const a = player.audio;
    $('mini-prog').style.width = a.duration ? `${(a.currentTime / a.duration) * 100}%` : '0';
  }
  if (w === 'blocked') toast('點一下播放鍵開始播放');
  if (w === 'error') toast('這首播不了，可能家裡離線', true);
});
library.on((k) => { if (k === 'music' && library.music) player.setLibrary(library.music.tracks); });

// ---------- 開機 ----------
if (library.music) player.setLibrary(library.music.tracks);
player.restoreLocal();
if (library.music) player.setLibrary(library.music.tracks);
player.mediaSession();
renderLink();
pocket = mountPocketPad({
  app: $('app'),
  view: () => $('app').dataset.view,
  go, sfx, toast,
  togglePlay: () => player.toggle(),
  toggleMini: () => { if ($('mini').hidden) toast('這一頁沒有播放條'); else { sfx.move(); setMiniMin(!miniMin); } },
  nowPlaying: () => player.current?.title || '',
});
window.__pocket = pocket; // 測試用
render();
if (vault.key) {
  startPing();
  vault.ensureTicket().then(() => { renderMini(); player.mediaSession(); }).catch(() => {});
  library.load('music').then(() => player.restoreHome());
}

// 首頁會被瀏覽器暫存（GitHub Pages 給 10 分鐘，iPhone 重開分頁常拿舊的）：
// 開啟、回到畫面時跳過暫存問一次最新版號，不一樣就換新的。正在播歌不打斷；同一版只試一次。
async function checkUpdate() {
  if (document.visibilityState !== 'visible' || player.playing) return;
  try {
    const html = await (await fetch('./index.html', { cache: 'no-store' })).text();
    const next = html.match(/app\.js\?v=(\d+)/)?.[1];
    const now = new URL(import.meta.url).searchParams.get('v');
    if (!next || next === now || player.playing || sessionStorage.getItem('mypocket.updated') === next) return;
    sessionStorage.setItem('mypocket.updated', next);
    location.replace(`${location.pathname}?u=${next}${location.hash}`);
  } catch { /* 沒網路就照舊版用 */ }
}
checkUpdate();
document.addEventListener('visibilitychange', checkUpdate);
window.addEventListener('pageshow', (e) => { if (e.persisted) checkUpdate(); });

// ?selftest：自動測音樂流程（cairn/PLAN.md 階段 2 驗收）
if (new URLSearchParams(location.search).has('selftest')) import('./selftest.js?v=2612171150').then((m) => m.run());
