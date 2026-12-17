// 音樂：清單（歌曲／專輯／歌手）與播放頁。播放本身在 player.js，離開這頁歌也不停。
import { sfx } from './sfx.js?v=2612171454';
import { $, esc, fmtTime, toast, go } from './ui.js?v=2612171454';
import { vault } from './vault.js?v=2612171454';
import { player, GROUPS } from './player.js?v=2612171454';
import { library } from './library.js?v=2612171454';
import { parseLrc, rowAt } from './lyrics.js?v=2612171454';
import { mountFx } from './fx.js?v=2612171454';

const ui = { tab: 'songs', group: null, q: '', scroll: {} }; // 留在記憶體：回到音樂頁還在原地
const coll = new Intl.Collator('zh-Hant-TW');
const bg = (t, s = 96) => (t && t.coverId ? `style="background-image:url('${esc(vault.cover(t.coverId, s))}')"` : '');

function tracks() { return library.music?.tracks || []; }
function filtered() {
  const q = ui.q.trim().toLowerCase();
  const all = tracks();
  return q ? all.filter((t) => `${t.title} ${t.artist} ${t.album}`.toLowerCase().includes(q)) : all;
}
function groups(key) {
  const m = new Map();
  for (const t of filtered()) {
    const k = t[key] || '（未知）';
    if (!m.has(k)) m.set(k, []);
    m.get(k).push(t);
  }
  return [...m.entries()].sort((a, b) => (a[0] === SINGLE) - (b[0] === SINGLE) || coll.compare(a[0], b[0]));
}
// MyCatch 把單曲的專輯欄寫成「單曲」：清單裡不重複顯示，專輯頁把它們排在最後
const SINGLE = '單曲';
const realAlbum = (t) => t.album && t.album !== SINGLE && t.album !== t.title;
const byTrackNo = (a, b) => (a.trackNo || 999) - (b.trackNo || 999) || coll.compare(a.title, b.title);

function rowHTML(t, no) {
  const cur = player.current && player.current.id === t.id;
  return `<button class="row${cur ? ' cur' : ''}" data-id="${t.id}" type="button">
    ${no != null ? `<span class="no">${no}</span>` : `<span class="cv" ${bg(t)}></span>`}
    <span class="tx"><b class="song"><i>${esc(t.title)}</i>${t.hasLrc ? '<span class="lrc">詞</span>' : ''}</b><small>${esc(t.artist)}${realAlbum(t) ? `　${esc(t.album)}` : ''}</small></span>
    <span class="du">${fmtTime(t.duration)}</span></button>`;
}

// ---------------- 清單 ----------------
export function mountList(el) {
  el.innerHTML = `<div class="scroll" id="mscroll"><div class="m-head">
      <div class="m-tabs" role="tablist">
        <button class="m-tab" data-tab="songs" type="button">歌曲</button>
        <button class="m-tab" data-tab="album" type="button">專輯</button>
        <button class="m-tab" data-tab="artist" type="button">歌手</button>
      </div>
      <input class="search" id="mq" type="search" placeholder="找歌名、歌手、專輯" autocomplete="off" enterkeyhint="search">
    </div><div id="mbody"></div></div>`;
  const body = el.querySelector('#mbody');
  const sc = el.querySelector('#mscroll');
  const qi = el.querySelector('#mq');
  qi.value = ui.q;

  let shownGroup = player.group;
  function render() {
    shownGroup = player.group;
    el.querySelectorAll('.m-tab').forEach((b) => b.classList.toggle('on', b.dataset.tab === ui.tab));
    const list = filtered();
    if (!library.music) {
      body.innerHTML = `<div class="empty">${library.error.music ? `${esc(library.error.music)}<br>` : ''}${vault.key ? '正在向家裡拿曲庫…' : '還沒有入口鑰匙，請到「設定」貼上。'}</div>`;
      return;
    }
    if (ui.group) { // 某張專輯或某位歌手的歌
      const songs = list.filter((t) => (t[ui.group.key] || '（未知）') === ui.group.name);
      if (ui.group.key === 'album') songs.sort(byTrackNo);
      const lead = songs[0];
      body.innerHTML = `<button class="btn small" id="gback" data-pk-back type="button" style="margin-bottom:12px">‹ 全部${ui.group.key === 'album' ? '專輯' : '歌手'}</button>
        <div class="detail-head"><span class="cv" ${bg(lead, 256)}></span><div class="tx"><h2>${esc(ui.group.name)}</h2>
        <small>${ui.group.key === 'album' && lead ? `${esc(lead.artist)}　` : ''}${songs.length} 首</small></div></div>
        <div class="m-actions"><button class="btn primary" data-play="list" type="button">全部播放</button><button class="btn" data-play="shuffle" type="button">隨機播放</button></div>
        <div class="rows" style="margin-top:8px">${songs.map((t) => rowHTML(t, ui.group.key === 'album' ? (t.trackNo || '·') : null)).join('')}</div>`;
      body.dataset.ids = songs.map((t) => t.id).join(',');
      return;
    }
    if (ui.tab === 'songs') {
      const g = player.group;
      const songs = g === 'A' ? list : list.filter((t) => t.group === g);
      // 分類跟播放頁右邊那顆是同一個：切這裡，下一首起也換；旁邊那顆＝隨機播這一類
      body.innerHTML = `<div class="m-filter">${GROUPS.map((k) => `<button class="m-g${k === g ? ' on' : ''}" data-g="${k}" type="button" aria-label="${GROUP_LABEL[k]}"><b>${k}</b><small>${k === 'A' ? list.length : list.filter((t) => t.group === k).length}</small></button>`).join('')}
        <button class="m-g shuf" data-play="shuffle" type="button" aria-label="隨機播放這一類">${MODE_ICON.shuffle}</button></div>
        ${songs.length ? `<div class="rows" style="margin-top:6px">${songs.map((t) => rowHTML(t)).join('')}</div>` : '<div class="empty">找不到符合的歌</div>'}`;
      body.dataset.ids = songs.map((t) => t.id).join(',');
      return;
    }
    const gs = groups(ui.tab);
    if (!gs.length) { body.innerHTML = '<div class="empty">找不到符合的歌</div>'; return; }
    if (ui.tab === 'album') {
      body.innerHTML = `<div class="albums">${gs.map(([name, ts]) => {
        const lead = ts.find((t) => t.coverId) || ts[0];
        return `<button class="album" data-group="${esc(name)}" type="button"><span class="cv" ${bg(lead, 256)}>${lead.coverId ? '' : '沒有封面'}</span>
          <b>${esc(name === SINGLE ? '單曲（各歌手）' : name)}</b><small>${name === SINGLE ? '' : `${esc(lead.artist)}　`}${ts.length} 首</small></button>`;
      }).join('')}</div>`;
    } else {
      body.innerHTML = `<div class="rows">${gs.map(([name, ts]) => {
        const lead = ts.find((t) => t.coverId) || ts[0];
        return `<button class="row" data-group="${esc(name)}" type="button"><span class="cv" ${bg(lead)}></span>
          <span class="tx"><b>${esc(name)}</b><small>${ts.length} 首</small></span></button>`;
      }).join('')}</div>`;
    }
  }

  el.querySelectorAll('.m-tab').forEach((b) => { b.onclick = () => { sfx.move(); ui.tab = b.dataset.tab; ui.group = null; render(); sc.scrollTop = 0; }; });
  let qt;
  qi.addEventListener('input', () => { clearTimeout(qt); qt = setTimeout(() => { ui.q = qi.value; render(); }, 150); });
  body.addEventListener('click', (e) => {
    const row = e.target.closest('[data-id]');
    const grp = e.target.closest('[data-group]');
    const pl = e.target.closest('[data-play]');
    const ids = (body.dataset.ids || '').split(',').filter(Boolean);
    if (e.target.closest('#gback')) { sfx.back(); ui.group = null; render(); sc.scrollTop = ui.scroll.groups || 0; return; }
    if (grp) { sfx.select(); ui.scroll.groups = sc.scrollTop; ui.group = { key: ui.tab, name: grp.dataset.group }; render(); sc.scrollTop = 0; return; }
    const gb = e.target.closest('[data-g]');
    // 歌曲分頁點出來的清單沿用目前分類；專輯、歌手照那份清單（分類回到 A）
    const group = !ui.group && ui.tab === 'songs' ? player.group : 'A';
    if (gb) {
      sfx.select();
      if (player.setGroup(gb.dataset.g)) { render(); sc.scrollTop = 0; } else toast('這一類還沒有歌');
      return;
    }
    if (pl) {
      sfx.select();
      if (!ids.length) return;
      if (pl.dataset.play === 'shuffle') { player.setShuffle(true); player.playList(ids, undefined, group); }
      else { player.setShuffle(false); player.playList(ids, ids[0], group); }
      return;
    }
    if (row) {
      sfx.select();
      if (player.current && player.current.id === row.dataset.id) { if (!player.playing) player.toggle(); go('player'); return; }
      player.playList(ids, row.dataset.id, group);
    }
  });
  const offP = player.on((w) => {
    if ((w === 'state' || w === 'track') && player.group !== shownGroup && ui.tab === 'songs' && !ui.group) { render(); return; }
    if (w !== 'track') return;
    el.querySelectorAll('.row.cur').forEach((r) => r.classList.remove('cur'));
    const cur = player.current && el.querySelector(`.row[data-id="${player.current.id}"]`);
    if (cur) cur.classList.add('cur');
  });
  const offL = library.on((k) => { if (k === 'music') render(); });
  render();
  sc.scrollTop = ui.scroll[ui.tab] || 0;
  return () => { ui.scroll[ui.tab] = sc.scrollTop; offP(); offL(); };
}

// ---------------- 播放頁 ----------------
const lrcCache = new Map();
async function getLrc(t) {
  if (!t.hasLrc) return null;
  if (lrcCache.has(t.id)) return lrcCache.get(t.id);
  const res = await vault.api(`/api/music/lrc/${t.id}`, { raw: true });
  if (!res.ok) return null;
  const parsed = parseLrc(await res.text());
  lrcCache.set(t.id, parsed);
  return parsed;
}
const svg = (body) => `<svg class="pico" viewBox="0 0 24 24" aria-hidden="true">${body}</svg>`;
const LOOP = '<path d="M4 12V10a3 3 0 0 1 3-3h13M17 4l3 3-3 3M20 12v2a3 3 0 0 1-3 3H4M7 20l-3-3 3-3"/>';
// 播放模式：順序循環／單曲循環（中間加 1）／隨機循環，一顆鍵輪流切
const MODE_ICON = {
  all: svg(LOOP),
  one: svg(`${LOOP}<path d="M11 10.5l1.5-1v5"/>`),
  shuffle: svg('<path d="M3 7h3.5c5 0 6 10 11 10H20M3 17h3.5c5 0 6-10 11-10H20M17 4l3 3-3 3M17 14l3 3-3 3"/>'),
};
const MODE_LABEL = { all: '順序循環', one: '單曲循環', shuffle: '隨機循環' };
const GROUP_LABEL = { A: '全部', J: 'J-pop', K: 'K-pop', L: '作業用背景樂' };

export function mountPlayer(el) {
  if (!player.current) { go('music', true); return () => {}; }
  el.innerHTML = `<div class="pl" id="pl">
    <div class="pl-cover" id="pcv"></div>
    <div class="pl-meta"><h2 id="ptitle"></h2><p id="partist"></p></div>
    <div class="lyr" id="plyr"></div>
    <div class="pl-prog"><div class="seek"><input class="range" id="pseek" type="range" min="0" max="1000" value="0" step="1" aria-label="進度"><span class="disc-rail" aria-hidden="true"><i class="disc"></i></span></div>
      <div class="pl-time"><span id="pcur">0:00</span><span id="pdur">0:00</span></div></div>
    <div class="pl-btns">
      <button class="pb" id="bmode" type="button"></button>
      <button class="pb" id="bprev" type="button" aria-label="上一首"><i class="ico-prev"></i></button>
      <button class="pb big" id="bplay" data-pk-default type="button" aria-label="播放"></button>
      <button class="pb" id="bnext" type="button" aria-label="下一首"><i class="ico-next"></i></button>
      <button class="pb grp" id="bgroup" type="button"></button>
    </div></div>`;
  const q = (id) => el.querySelector(`#${id}`);
  const seek = q('pseek');
  const setProg = (pct) => seek.parentElement.style.setProperty('--p', `${pct}%`); // 進度條和上面那張唱片一起吃
  let lyr = null; // {timed, rows}
  let lastRow = -2;
  let dragging = false;
  const fx = mountFx(el.querySelector('#pl'), player.audio);

  function renderTrack() {
    const t = player.current;
    if (!t) return;
    const cv = q('pcv');
    if (t.coverId) { cv.className = 'pl-cover'; cv.style.backgroundImage = `url('${vault.cover(t.coverId, 512)}')`; cv.innerHTML = ''; }
    else { cv.className = 'pl-cover none'; cv.style.backgroundImage = ''; cv.innerHTML = '<i class="reel"></i>'; }
    q('ptitle').textContent = t.title;
    q('partist').textContent = [t.artist, realAlbum(t) ? t.album : ''].filter(Boolean).join('　');
    fx.track(t, cv);
    lyr = null; lastRow = -2;
    const box = q('plyr');
    box.className = 'lyr';
    box.innerHTML = t.hasLrc ? '<p class="none">讀取歌詞…</p>' : '<p class="none">這首沒有歌詞</p>';
    if (t.hasLrc) {
      const id = t.id;
      getLrc(t).then((p) => {
        if (!player.current || player.current.id !== id) return;
        lyr = p;
        if (!p || !p.rows.length) { box.innerHTML = '<p class="none">這首沒有歌詞</p>'; return; }
        if (!p.timed) {
          box.className = 'lyr static';
          box.innerHTML = `<p class="note">這份歌詞沒有時間軸，不會跟著歌走</p>${p.rows.map((r) => `<p class="ln">${esc(r.main)}</p>`).join('')}`;
        } else renderLyric(true);
      }).catch(() => { box.innerHTML = '<p class="none">歌詞讀不到</p>'; });
    }
    renderState();
    renderTime();
  }
  // 正在唱的那句大而亮、翻譯琥珀色，上下各一句淡的
  function renderLyric(force) {
    if (!lyr || !lyr.timed) return;
    const i = rowAt(lyr.rows, player.audio.currentTime);
    if (i === lastRow && !force) return;
    lastRow = i;
    const line = (r, cls) => (r ? `<p class="ln ${cls}">${esc(r.main) || '♪'}${r.sub.map((s) => `<span class="tr">${esc(s)}</span>`).join('')}</p>` : `<p class="ln ${cls}">&nbsp;</p>`);
    const rows = lyr.rows;
    q('plyr').innerHTML = i < 0
      ? line(null, '') + line({ main: '♪', sub: [] }, 'now') + line(rows[0], '')
      : line(rows[i - 1], '') + line(rows[i], 'now') + line(rows[i + 1], '');
  }
  function renderState() {
    q('bplay').innerHTML = player.playing ? '<i class="ico-pause"></i>' : '<i class="ico-play"></i>';
    q('bplay').setAttribute('aria-label', player.playing ? '暫停' : '播放');
    q('bmode').innerHTML = MODE_ICON[player.mode];
    q('bmode').setAttribute('aria-label', MODE_LABEL[player.mode]);
    q('bgroup').textContent = player.group;
    q('bgroup').classList.toggle('on', player.group !== 'A'); // 反白＝正在只聽某一類
    q('bgroup').setAttribute('aria-label', `分類：${GROUP_LABEL[player.group]}`);
    q('pl').classList.toggle('playing', player.playing);
    fx.state(player.playing);
  }
  function renderTime() {
    const a = player.audio;
    const d = isFinite(a.duration) && a.duration ? a.duration : (player.current?.duration || 0);
    if (!dragging) {
      const v = d ? Math.round((a.currentTime / d) * 1000) : 0;
      seek.value = v;
      setProg(v / 10);
      q('pcur').textContent = fmtTime(a.currentTime);
    }
    q('pdur').textContent = fmtTime(d);
    renderLyric(false);
  }
  seek.addEventListener('input', () => {
    dragging = true;
    const d = player.audio.duration || player.current?.duration || 0;
    setProg(seek.value / 10);
    q('pcur').textContent = fmtTime((seek.value / 1000) * d);
  });
  seek.addEventListener('change', () => {
    const d = player.audio.duration || 0;
    player.seek((seek.value / 1000) * d);
    dragging = false;
    lastRow = -2;
  });
  q('bplay').onclick = () => { sfx.move(); player.toggle(); };
  q('bprev').onclick = () => { sfx.move(); player.prev(); };
  q('bnext').onclick = () => { sfx.move(); player.next(); };
  q('bmode').onclick = () => { sfx.select(); player.cycleMode(); toast(MODE_LABEL[player.mode]); };
  q('bgroup').onclick = () => {
    sfx.select();
    // 往下一類切，空的類別跳過
    for (let k = 1; k < GROUPS.length; k++) {
      const g = GROUPS[(GROUPS.indexOf(player.group) + k) % GROUPS.length];
      const n = player.setGroup(g);
      if (n) { toast(`${GROUP_LABEL[g]}　${n} 首`); return; }
    }
    toast('家裡還沒分好類');
  };
  const onKey = (e) => {
    if (e.target.closest('input[type=search], textarea')) return;
    if (e.key === ' ') { e.preventDefault(); player.toggle(); }
    else if (e.key === 'ArrowRight') player.seek(player.audio.currentTime + 10);
    else if (e.key === 'ArrowLeft') player.seek(player.audio.currentTime - 10);
    else if (e.key === 'PageDown' || e.key === 'PageUp') { e.preventDefault(); player.seek(player.audio.currentTime + (e.key === 'PageDown' ? 10 : -10)); } // 掌機的 L／R
  };
  document.addEventListener('keydown', onKey);
  const off = player.on((w) => {
    if (w === 'track') renderTrack();
    else if (w === 'state') renderState();
    else if (w === 'time') renderTime();
  });
  renderTrack();
  $('title').innerHTML = '<b>播放中</b>';
  return () => { off(); fx.destroy(); document.removeEventListener('keydown', onKey); };
}
