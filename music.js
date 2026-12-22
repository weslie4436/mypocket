// 音樂：唱片牆、歌曲、歌手、搜尋，和播放頁。播放本身在 player.js，離開這頁歌也不停。
// - 唱片牆：左右翻，▶ 直接播這張；點中間那張翻到背面看曲目。往左第一張是「隨機聽」。
// - 播放頁的封面也是一面牆：往左滑下一首、往右滑上一首。
// - 每首歌右邊的 ⋯（或長按）：下一首播放、加到接下來、喜歡、加入歌單、看專輯、看歌手。
import { sfx } from './sfx.js?v=2612222338';
import { $, esc, fmtTime, toast, go, goBack, menu, sheet, askText, ask, onHold } from './ui.js?v=2612222338';
import { vault } from './vault.js?v=2612222338';
import { player } from './player.js?v=2612222338';
import { crate, radio } from './crate.js?v=2612222338';
import { library } from './library.js?v=2612222338';
import { covers } from './covers.js?v=2612222338';
import { coverflow } from './coverflow.js?v=2612222338';
import { particles } from './particles.js?v=2612222338';
import { parseLrc, rowAt } from './lyrics.js?v=2612222338';
import { mountFx } from './fx.js?v=2612222338';
import { ICON } from './icons.js?v=2612222338';

const TABS = [['wall', '唱片', 'disc'], ['songs', '歌曲', 'tracks'], ['artists', '歌手', 'person'], ['find', '搜尋', 'search']];
const SORTS = [['new', '最近加入'], ['top', '最常聽'], ['artist', '照歌手'], ['title', '照歌名']];
const TAB_STORE = 'mypocket.musicTab', SORT_STORE = 'mypocket.songSort';
const pick = (k, list, d) => { const v = localStorage.getItem(k); return list.some((x) => x[0] === v) ? v : d; };
const ui = { tab: pick(TAB_STORE, TABS, 'wall'), sort: pick(SORT_STORE, SORTS, 'new'), q: '', key: '', scroll: {} }; // 留在記憶體：回到音樂頁還在原地
const coll = new Intl.Collator('zh-Hant-TW');

// ---------------- 一首歌的列 ----------------
const lrcTag = (t) => (t.hasLrc ? '<i class="lrc">詞</i>' : '');
function rowHTML(t, no, plain) { // plain：整張都是同一個人唱的，就不每列重複歌手
  return `<div class="row song${plain ? ' plain' : ''}${player.current?.id === t.id ? ' cur' : ''}" data-id="${t.id}">
    <button class="row-main" type="button">${no != null ? `<span class="no">${no}</span>` : `<span class="cv" ${covers.at(t.coverId, 96)}></span>`}
      <span class="tx"><b><span>${esc(t.title)}</span>${lrcTag(t)}</b>${plain ? '' : `<small>${esc(t.artist)}</small>`}</span></button>
    <button class="row-more" type="button" aria-label="更多">${ICON.more}</button></div>`;
}
// 列的點、⋯、長按。play(id)＝點了要做什麼
function bindRows(root, play, extra = {}) {
  root.addEventListener('click', (e) => {
    const row = e.target.closest('.song');
    if (!row) return;
    if (e.target.closest('.row-more')) { sfx.move(); songMenu(row.dataset.id, extra); return; }
    sfx.select();
    if (player.current?.id === row.dataset.id) { if (!player.playing) player.toggle(); go('player'); return; }
    play(row.dataset.id);
  });
  onHold(root, '.song', (row) => { sfx.move(); songMenu(row.dataset.id, extra); });
}
const paintCur = (root) => root.querySelectorAll('.song').forEach((r) => r.classList.toggle('cur', r.dataset.id === player.current?.id));

async function songMenu(id, { listId } = {}) {
  const t = crate.track(id);
  if (!t) return;
  const now = player.current?.id === id;
  const album = crate.record(`album:${t.album}`);
  const liked = crate.liked(id);
  const p = menu(`<span class="cv" ${covers.at(t.coverId, 96)}></span><span class="tx"><b>${esc(t.title)}</b><small>${esc(t.artist)}</small></span>`, [
    !now && { label: '下一首播放', value: 'soon', icon: ICON.soon },
    !now && { label: '加到接下來', value: 'later', icon: ICON.later },
    { label: liked ? '取消喜歡' : '喜歡', value: 'like', icon: liked ? ICON.hearted : ICON.heart },
    { label: '加入歌單', value: 'list', icon: ICON.add },
    listId && { label: '從這張歌單拿掉', value: 'drop', icon: ICON.trash },
    album && { label: `專輯：${t.album}`, value: 'album', icon: ICON.disc },
    { label: `歌手：${t.artist}`, value: 'artist', icon: ICON.person },
  ]);
  covers.fill($('sheet'));
  switch (await p) {
    case 'soon': player.enqueue(id, true); toast('下一首就播這首'); break;
    case 'later': player.enqueue(id, false); toast('排進接下來了'); break;
    case 'like': toast(crate.like(id) ? '加到喜歡的歌' : '取消喜歡'); break;
    case 'list': addToList(id); break;
    case 'drop': crate.dropFrom(listId, id); toast('從歌單拿掉了'); break;
    case 'album': ui.tab = 'wall'; go('music', { r: album.key }); break;
    case 'artist': go('music', { a: t.artist }); break;
    default:
  }
}
async function addToList(id) {
  const v = await menu('<span class="tx"><b>加入哪張歌單</b></span>', [
    { label: '新歌單', value: '+', icon: ICON.add },
    ...crate.lists.map((l) => ({ label: l.name, value: l.id, icon: ICON.tracks, on: false })),
  ]);
  if (!v) return;
  if (v === '+') {
    const name = await askText('新歌單叫什麼', `歌單 ${crate.lists.length + 1}`, '建立');
    if (name) { crate.newList(name, [id]); toast(`加到「${name}」`); }
    return;
  }
  const l = crate.lists.find((x) => x.id === v);
  toast(crate.addTo(v, id) ? `加到「${l.name}」` : `「${l.name}」裡已經有這首`);
}

// ---------------- 播一張 ----------------
const isNow = (r) => !!r && player.from.key === r.key && !!player.current;
// 這張會照什麼順序播（正在播的就是現在的順序）
const orderOf = (r) => (isNow(r) && r.loose ? player.queue.slice() : crate.plan(r));
function playRecord(r, { id = null, shuffle = false, order = null } = {}) {
  if (!r.ids.length) { toast('這張歌單還沒有歌'); return; }
  if (r.kind === 'song' || r.loose) player.start({ key: r.key, name: r.title, ids: order || crate.plan(r), id, fixed: true, loose: true });
  else player.start({ key: r.key, name: r.title, ids: r.ids, id, shuffle: id ? null : shuffle });
}
function toggleRecord(r) {
  if (isNow(r)) { player.toggle(); return; }
  playRecord(r);
}

// ---------------- 清單頁：四個分頁 ----------------
const empty = () => `<div class="empty">${library.error.music ? `${esc(library.error.music)}<br>` : ''}${vault.key ? '正在向家裡拿曲庫…' : '還沒有入口鑰匙，請到「設定」貼上'}</div>`;

export function mountList(el, { slot, params }) {
  slot.innerHTML = TABS.map(([k, nm, ic]) => `<button class="tab" data-tab="${k}" type="button">${ICON[ic]}<span>${nm}</span></button>`).join('');
  let pane = null, shown = '';
  function show(tab, p, force) {
    const artist = p.get('a') || '';
    const id = artist ? `artist:${artist}` : tab;
    if (id === shown && !force) { pane?.update?.(p); return; }
    if (pane) { ui.scroll[shown] = pane.top?.() || 0; pane.destroy(); }
    shown = id;
    el.innerHTML = '';
    slot.querySelectorAll('.tab').forEach((b) => b.classList.toggle('on', b.dataset.tab === (artist ? 'artists' : tab)));
    if (!library.music) { el.innerHTML = empty(); pane = { destroy() {} }; return; }
    pane = artist ? artistPane(el, artist) : { wall: wallPane, songs: songsPane, artists: artistsPane, find: findPane }[tab](el, p);
    pane.restore?.(ui.scroll[id] || 0);
  }
  slot.onclick = (e) => {
    const b = e.target.closest('.tab');
    if (!b) return;
    sfx.move();
    ui.tab = b.dataset.tab;
    localStorage.setItem(TAB_STORE, ui.tab);
    const again = !(new URLSearchParams(location.hash.slice(1)).get('r') || new URLSearchParams(location.hash.slice(1)).get('a'));
    if (again) show(ui.tab, new URLSearchParams()); else go('music', {}, { replace: true });
    if (ui.tab === 'find') pane.focus?.(); // iPhone 要在點的當下叫出鍵盤
  };
  const offs = [
    player.on((w) => { if (w === 'track') { paintCur(el); pane?.state?.(); } if (w === 'state') pane?.state?.(); }),
    library.on((k) => { if (k === 'music') show(ui.tab, new URLSearchParams(location.hash.slice(1)), true); }),
    crate.on((w) => { if (['likes', 'lists', 'merge'].includes(w)) pane?.changed?.(); }),
  ];
  show(ui.tab, params, true);
  return {
    update(p) { if (p.get('r')) ui.tab = 'wall'; show(ui.tab, p); },
    unmount() { ui.scroll[shown] = pane?.top?.() || 0; pane?.destroy(); offs.forEach((f) => f()); },
  };
}

// ---- 唱片牆
function recordHTML(r) {
  const pics = r.covers.length >= 4
    ? `<span class="q4">${r.covers.slice(0, 4).map((c) => `<i ${covers.at(c, 256)}></i>`).join('')}</span>`
    : r.covers[0] ? `<span class="q1" ${covers.at(r.covers[0], 512)}></span>` : '';
  const mark = r.icon || (r.kind === 'list' && !r.covers.length ? 'tracks' : '');
  return `${pics}${mark ? `<span class="mix">${ICON[mark]}</span>` : ''}<span class="eq"><i></i><i></i><i></i></span>`;
}
function wallPane(el, params) {
  let recs = crate.records();
  el.innerHTML = `<div class="g-wrap mw" id="mw"><div class="g-strip" id="ws"></div><div class="g-info" id="wi"></div>
    <div class="w-acts"><button class="btn sq" id="wl" type="button" aria-label="隨機播放">${ICON.shuffle}</button>
      <button class="btn primary go" id="wp" type="button"></button>
      <button class="btn sq" id="wr" type="button"></button></div>
    <div class="cf-pos" id="wb"></div></div>`;
  const q = (id) => el.querySelector(`#${id}`);
  const stage = q('ws');
  const at = (key) => recs.findIndex((r) => r.key === key);
  // 一開始停在：網址指定的 → 剛才翻到的 → 正在播（上次播）的那張 → 隨機聽
  const first = [params.get('r'), ui.key, player.current && player.from.key, player.current && crate.keyOf(player.current.id), 'mix:all'];
  const i0 = Math.max(0, ...first.map((k) => (k ? at(k) : -1)).filter((i) => i >= 0).slice(0, 1));
  let waiting = !player.current && !params.get('r') && !ui.key; // 這台第一次開：上次聽到哪要等家裡回，回來就轉過去
  const flow = coverflow(stage, {
    count: recs.length, start: i0, square: true, max: 330, fill: 0.76, cy: 0.46, pos: q('wb'),
    html: (i) => recordHTML(recs[i]),
    cls: (i) => recs[i].kind,
    onChange: info,
    onSettle: (i, by) => { if (by) waiting = false; marks(); },
    onMove: (d) => particles.flow(d),
    onOpen: () => open(recs[flow.sel]),
    onHold: () => { const r = recs[flow.sel]; if (r.kind === 'song') songMenu(r.ids[0]); else if (r.kind === 'list') listMenu(r); else open(r); },
  });
  const rec = () => recs[flow.sel];
  function open(r) {
    if (!r) return;
    if (r.kind === 'song') { sfx.select(); toggleRecord(r); return; } // 單曲沒有背面，點了就播
    sfx.select();
    go('music', { r: r.key });
  }
  function info() {
    const r = rec();
    if (!r) return;
    ui.key = r.key;
    q('wi').innerHTML = `<h2>${esc(r.title)}</h2><p>${esc(r.sub)}</p>`;
    const one = r.kind === 'song';
    q('wl').classList.toggle('off', !one && r.ids.length < 2);
    q('wl').innerHTML = one ? (crate.liked(r.ids[0]) ? ICON.hearted : ICON.heart) : ICON.shuffle; // 單曲沒得隨機，放喜歡
    q('wl').setAttribute('aria-label', one ? '喜歡' : '隨機播放');
    q('wr').innerHTML = r.kind === 'song' ? ICON.more : ICON.tracks;
    q('wr').setAttribute('aria-label', r.kind === 'song' ? '更多' : '看曲目');
    state();
  }
  function state() {
    if (waiting && player.current) {
      waiting = false;
      const i = at(crate.keyOf(player.current.id));
      if (i >= 0) flow.go(i, { instant: true });
    }
    const on = isNow(rec()) && player.playing;
    q('wp').innerHTML = on ? ICON.pause : ICON.play;
    q('wp').setAttribute('aria-label', on ? '暫停' : '播放');
    marks();
    back?.state();
  }
  function marks() { flow?.each((c, i) => { const now = isNow(recs[i]); c.classList.toggle('now', now); c.classList.toggle('run', now && player.playing); }); }
  q('wp').onclick = () => { sfx.select(); toggleRecord(rec()); };
  q('wl').onclick = () => {
    const r = rec();
    sfx.select();
    if (r.kind === 'song') { toast(crate.like(r.ids[0]) ? '加到喜歡的歌' : '取消喜歡'); return; }
    playRecord(r, { shuffle: true });
    toast('隨機播放');
  };
  q('wr').onclick = () => { const r = rec(); if (r.kind === 'song') { sfx.move(); songMenu(r.ids[0]); } else open(r); };

  // 翻到背面：曲目。網址多一個 r，左緣滑回來、返回鍵都會翻回正面
  let back = null;
  function flip(key, instant) {
    if ((back?.key || '') === (key || '')) return;
    back?.close();
    back = null;
    const r = key && crate.record(key);
    if (!r) return;
    const i = at(key);
    if (i >= 0 && i !== flow.sel) flow.go(i, { instant: true });
    back = backSide(q('mw'), r, flow.card(), instant);
  }
  const lay = () => {
    const s = stage.getBoundingClientRect(), v = $('sky').getBoundingClientRect(), n = q('wi').getBoundingClientRect();
    return { x: s.left - v.left + s.width / 2, y: flow.ground - v.top + 26, r: s.width * 0.68, phi: 0.36, gain: 1, tint: 0.45, quiet: [s.left - v.left + 30, n.top - v.top + 4, s.right - v.left - 30, n.bottom - v.top + 76] };
  };
  particles.scene('disc', lay);
  const onKey = (e) => {
    if (e.target.closest('input') || back) return;
    if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') { e.preventDefault(); flow.step(e.key === 'ArrowLeft' ? -1 : 1); }
    else if (e.key === 'Enter') { e.preventDefault(); open(rec()); }
    else if (e.key === ' ') { e.preventDefault(); toggleRecord(rec()); }
  };
  document.addEventListener('keydown', onKey);
  info();
  flip(params.get('r'), true);
  return {
    update(p) { flip(p.get('r')); },
    state,
    changed() { // 喜歡、歌單有變：架上可能多一張、少一張，停在原來那張
      const key = ui.key;
      recs = crate.records();
      flow.reset(recs.length, Math.max(0, at(key)));
      info();
      if (back && !crate.record(back.key)) goBack('music'); else back?.changed();
    },
    destroy() { document.removeEventListener('keydown', onKey); back?.close(true); flow.destroy(); },
  };
}

// ---- 唱片背面：曲目清單，下緣是播放鍵
function backSide(root, r, card, instant) {
  const el = document.createElement('section');
  el.className = 'rec';
  let order = [];
  function fill() {
    r = crate.record(r.key) || r;
    order = orderOf(r);
    const songs = order.map(crate.track).filter(Boolean);
    const same = new Set(songs.map((t) => t.coverId)).size === 1; // 整張同一個封面就寫曲號，不重複同一張圖
    const solo = new Set(songs.map((t) => t.artist)).size === 1;
    el.innerHTML = `<header class="rec-h"><button class="cv" type="button" aria-label="翻回正面">${recordHTML(r)}</button><div class="tx"><h2>${esc(r.title)}</h2><small>${esc(r.sub)}</small></div>
        ${r.kind === 'list' ? `<button class="row-more" id="lm" type="button" aria-label="更多">${ICON.more}</button>` : ''}</header>
      <div class="rec-list songs">${songs.map((t, i) => rowHTML(t, same ? i + 1 : null, solo)).join('') || '<div class="empty">在任何一首歌右邊的 ⋯<br>選「加入歌單」就會放進來</div>'}</div>
      <footer class="w-acts"><button class="btn sq${r.loose || r.ids.length < 2 ? ' off' : ''}" id="bl" type="button" aria-label="隨機播放">${ICON.shuffle}</button>
        <button class="btn primary go" id="bp" type="button"></button><span class="btn sq off"></span></footer>`;
    covers.fill(el.querySelector('.rec-h'));
    covers.fillLazy(el.querySelector('.rec-list'));
    el.querySelector('.cv').onclick = () => { sfx.back(); goBack('music'); };
    el.querySelector('#bp').onclick = () => { sfx.select(); if (isNow(r)) player.toggle(); else playRecord(r, { order: r.loose ? order : null }); };
    el.querySelector('#bl').onclick = () => { sfx.select(); playRecord(r, { shuffle: true }); toast('隨機播放'); };
    const lm = el.querySelector('#lm');
    if (lm) lm.onclick = () => { sfx.move(); listMenu(r); };
    state();
  }
  function state() {
    const on = isNow(r) && player.playing, b = el.querySelector('#bp');
    b.innerHTML = on ? ICON.pause : ICON.play;
    b.setAttribute('aria-label', on ? '暫停' : '播放');
  }
  bindRows(el, (id) => playRecord(r, { id, order: r.loose ? order : null }), { listId: r.kind === 'list' ? r.key.slice(5) : null });
  fill();
  root.appendChild(el);
  root.classList.add('flipped');
  const box = card?.getBoundingClientRect(), me = el.getBoundingClientRect();
  const small = box ? `translate(${(box.left + box.width / 2 - me.left - me.width / 2).toFixed(0)}px,${(box.top + box.height / 2 - me.top - me.height / 2).toFixed(0)}px) scale(${(box.width / me.width).toFixed(3)},${(box.height / me.height).toFixed(3)})` : 'scale(.6)';
  if (!instant) {
    card?.animate([{ filter: 'none' }, { transform: 'translateZ(40px) rotateY(90deg)', filter: 'brightness(1.6)' }], { duration: 120, easing: 'ease-in' });
    el.animate([{ transform: `perspective(900px) ${small} rotateY(-90deg)`, opacity: 0 }, { opacity: 1, offset: 0.3 }, { transform: 'perspective(900px)' }], { duration: 270, delay: 90, easing: 'cubic-bezier(.2,.75,.25,1)', fill: 'backwards' });
  }
  return {
    key: r.key,
    state,
    changed: fill,
    close(now) {
      root.classList.remove('flipped');
      if (now) { el.remove(); return; }
      el.style.pointerEvents = 'none';
      el.animate([{ transform: 'perspective(900px)', opacity: 1 }, { transform: `perspective(900px) ${small} rotateY(-90deg)`, opacity: 0 }], { duration: 190, easing: 'ease-in', fill: 'forwards' }).finished.then(() => el.remove(), () => el.remove());
    },
  };
}
async function listMenu(r) {
  const id = r.key.slice(5);
  const v = await menu(`<span class="tx"><b>${esc(r.title)}</b></span>`, [{ label: '改名字', value: 'name', icon: ICON.pen }, { label: '刪除這張歌單', value: 'drop', icon: ICON.trash, danger: true }]);
  if (v === 'name') { const n = await askText('歌單叫什麼', r.title, '改名'); if (n) crate.renameList(id, n); }
  if (v === 'drop' && await ask(`刪除「${esc(r.title)}」？`, '只刪歌單，裡面的歌都還在。', [{ label: '刪除', value: true, primary: true }, { label: '留著', value: false }])) crate.dropList(id);
}

// ---- 歌曲
const calm = (gain = 0.4) => particles.scene('disc', (W, H) => ({ x: W / 2, y: H * 0.98, r: W * 0.9, phi: 0.5, gain, tint: 0.45 }));
function songsPane(el) {
  el.innerHTML = `<div class="scroll" id="sc"><div class="m-top"><button class="btn" id="so" type="button"></button><button class="btn primary" id="sh" type="button" aria-label="隨機播放全部">${ICON.shuffle}</button></div><div class="rows songs" id="rs"></div></div>`;
  const sc = el.querySelector('#sc'), rs = el.querySelector('#rs');
  let ids = [];
  function render() {
    const list = crate.songs(ui.sort);
    ids = list.map((t) => t.id);
    el.querySelector('#so').innerHTML = `${ICON.sort}<span>${SORTS.find((s) => s[0] === ui.sort)[1]}</span>`;
    rs.innerHTML = list.map((t) => rowHTML(t)).join('') || '<div class="empty">曲庫是空的</div>';
    covers.fillLazy(rs);
  }
  bindRows(rs, (id) => player.start({ key: `songs:${ui.sort}`, name: '全部歌曲', ids, id }));
  el.querySelector('#sh').onclick = () => { sfx.select(); playRecord(crate.record('mix:all') || { key: 'songs', title: '全部歌曲', ids, kind: 'mix', loose: true }); toast('隨機播放'); };
  el.querySelector('#so').onclick = async () => {
    sfx.move();
    const v = await menu('<span class="tx"><b>怎麼排</b></span>', SORTS.map(([k, n]) => ({ label: n, value: k, on: k === ui.sort })));
    if (!v) return;
    ui.sort = v;
    localStorage.setItem(SORT_STORE, v);
    render();
    sc.scrollTop = 0;
  };
  render();
  calm();
  return { destroy() {}, top: () => sc.scrollTop, restore: (y) => { sc.scrollTop = y; } };
}

// ---- 歌手
function artistsPane(el) {
  const m = new Map();
  for (const t of crate.all()) { if (!m.has(t.artist)) m.set(t.artist, []); m.get(t.artist).push(t); }
  const list = [...m.entries()].sort((a, b) => coll.compare(a[0], b[0]));
  el.innerHTML = `<div class="scroll" id="sc"><div class="rows">${list.map(([a, ts]) => `<button class="row" data-a="${esc(a)}" type="button"><span class="cv round" ${covers.at((ts.find((t) => t.coverId) || ts[0]).coverId, 96)}></span><span class="tx"><b><span>${esc(a)}</span></b></span></button>`).join('')}</div></div>`;
  const sc = el.querySelector('#sc');
  covers.fillLazy(sc);
  sc.onclick = (e) => { const b = e.target.closest('[data-a]'); if (b) { sfx.select(); go('music', { a: b.dataset.a }); } };
  calm();
  return { destroy() {}, top: () => sc.scrollTop, restore: (y) => { sc.scrollTop = y; } };
}
function artistPane(el, artist) {
  const songs = crate.songs('new').filter((t) => t.artist === artist), ids = songs.map((t) => t.id);
  const key = `artist:${artist}`;
  el.innerHTML = `<div class="g-wrap"><section class="rec page"><header class="rec-h"><span class="cv round" ${covers.at(songs[0]?.coverId, 256)}></span><div class="tx"><h2>${esc(artist)}</h2></div></header>
    <div class="rec-list songs">${songs.map((t) => rowHTML(t, null, true)).join('') || '<div class="empty">沒有這位歌手的歌</div>'}</div>
    <footer class="w-acts"><button class="btn sq${ids.length < 2 ? ' off' : ''}" id="bl" type="button" aria-label="隨機播放">${ICON.shuffle}</button><button class="btn primary go" id="bp" type="button"></button><span class="btn sq off"></span></footer></section></div>`;
  const start = (o) => player.start({ key, name: artist, ids, ...o });
  const now = () => player.from.key === key && !!player.current;
  const state = () => { const on = now() && player.playing, b = el.querySelector('#bp'); b.innerHTML = on ? ICON.pause : ICON.play; b.setAttribute('aria-label', on ? '暫停' : '播放'); };
  bindRows(el.querySelector('.rec-list'), (id) => start({ id }));
  el.querySelector('#bp').onclick = () => { sfx.select(); if (now()) player.toggle(); else start({ shuffle: false }); };
  el.querySelector('#bl').onclick = () => { sfx.select(); start({ shuffle: true }); toast('隨機播放'); };
  covers.fill(el);
  state();
  calm();
  return { destroy() {}, state };
}

// ---- 搜尋
function findPane(el) {
  el.innerHTML = `<div class="scroll find" id="sc"><div class="m-top"><input class="search" id="mq" type="search" placeholder="歌名、歌手、專輯" autocomplete="off" autocorrect="off" enterkeyhint="search"></div><div id="rs"></div></div>`;
  const q = el.querySelector('#mq'), rs = el.querySelector('#rs'), sc = el.querySelector('#sc');
  q.value = ui.q;
  function render() {
    const hit = crate.search(ui.q);
    if (!ui.q.trim()) {
      const old = crate.recentTracks(20);
      rs.innerHTML = old.length ? `<h3 class="sec">最近聽過</h3><div class="rows songs">${old.map((t) => rowHTML(t)).join('')}</div>` : '';
    } else {
      const s = ui.q.trim().toLowerCase();
      const who = [...new Set(hit.map((t) => t.artist))].filter((a) => a.toLowerCase().includes(s)).slice(0, 3);
      const recs = crate.records().filter((r) => r.kind !== 'song' && r.title.toLowerCase().includes(s)).slice(0, 4);
      rs.innerHTML = hit.length || recs.length
        ? `<div class="rows">${recs.map((r) => `<button class="row" data-r="${esc(r.key)}" type="button"><span class="cv" ${covers.at(r.covers[0], 96)}></span><span class="tx"><b><span>${esc(r.title)}</span></b><small>${esc(r.sub)}</small></span></button>`).join('')}
          ${who.map((a) => `<button class="row" data-a="${esc(a)}" type="button"><span class="cv round" ${covers.at(hit.find((t) => t.artist === a).coverId, 96)}></span><span class="tx"><b><span>${esc(a)}</span></b><small>歌手</small></span></button>`).join('')}</div>
          <div class="rows songs">${hit.slice(0, 80).map((t) => rowHTML(t)).join('')}</div>`
        : '<div class="empty">找不到</div>';
    }
    covers.fillLazy(rs);
  }
  let timer;
  q.oninput = () => { clearTimeout(timer); timer = setTimeout(() => { ui.q = q.value; render(); sc.scrollTop = 0; }, 120); };
  q.onkeydown = (e) => { if (e.key === 'Enter') q.blur(); };
  // 點了搜到的歌：先播它，後面接相近的
  bindRows(rs, (id) => { q.blur(); const t = crate.track(id); player.start({ key: crate.record(`song:${id}`) ? `song:${id}` : `radio:${id}`, name: t.title, ids: radio(id), id, fixed: true, loose: true }); });
  rs.addEventListener('click', (e) => {
    const a = e.target.closest('[data-a]'), r = e.target.closest('[data-r]');
    if (a) { sfx.select(); go('music', { a: a.dataset.a }); }
    if (r) { sfx.select(); ui.tab = 'wall'; go('music', { r: r.dataset.r }); }
  });
  render();
  calm();
  return { destroy() { clearTimeout(timer); }, focus: () => q.focus(), top: () => sc.scrollTop, restore: (y) => { sc.scrollTop = y; } };
}

// ---------------- 播放頁 ----------------
const lrcCache = new Map();
async function getLrc(t) {
  if (!t.hasLrc) return null;
  if (lrcCache.has(t.id)) return lrcCache.get(t.id);
  const res = await vault.sure(`/api/music/lrc/${t.id}`, { raw: true }, () => player.current?.id === t.id);
  if (!res.ok) return null;
  const parsed = parseLrc(await res.text());
  lrcCache.set(t.id, parsed);
  return parsed;
}
const MODE_LABEL = { all: '順序循環', one: '單曲循環', shuffle: '隨機循環' };

function queueSheet() {
  const row = (id, i) => { const t = crate.track(id); return t ? `<div class="row song" data-i="${i}"><button class="row-main" type="button"><span class="cv" ${covers.at(t.coverId, 96)}></span><span class="tx"><b><span>${esc(t.title)}</span></b><small>${esc(t.artist)}</small></span></button><button class="row-more" type="button" aria-label="拿掉">${ICON.close}</button></div>` : ''; };
  const body = () => {
    const from = player.idx + 1, mine = player.queue.slice(from, from + player.manual), rest = player.queue.slice(from + player.manual, from + player.manual + 60);
    return `${mine.length ? `<h3 class="sec">你排的</h3>${mine.map((id, k) => row(id, from + k)).join('')}` : ''}
      ${rest.length ? `<h3 class="sec">${player.from.name && !player.from.key.startsWith('song:') ? `來自「${esc(player.from.name)}」` : '接著放'}</h3>${rest.map((id, k) => row(id, from + mine.length + k)).join('')}` : ''}
      ${mine.length + rest.length ? '' : '<div class="empty">這是最後一首，播完會從頭再來</div>'}`;
  };
  const p = sheet(`<h3>接下來</h3><div class="q-list songs">${body()}</div>`, { cls: 'tall' });
  const list = p.el.querySelector('.q-list');
  covers.fill(list);
  list.onclick = (e) => {
    const r = e.target.closest('.song');
    if (!r) return;
    if (e.target.closest('.row-more')) { sfx.back(); player.drop(+r.dataset.i); return; }
    sfx.select();
    p.close();
    player.jump(+r.dataset.i);
  };
  const off = player.on((w) => { if (w === 'track' || w === 'queue') { list.innerHTML = body(); covers.fill(list); } });
  p.done.then(off);
}

export function mountPlayer(el, { slot, params }) {
  if (!player.current) { queueMicrotask(() => go('music', {}, { replace: true })); return null; }
  slot.innerHTML = `<span class="gap"></span><button class="tab only" id="plike" type="button" aria-label="喜歡"></button><button class="tab only" id="pmore" type="button" aria-label="更多">${ICON.more}</button>`;
  el.innerHTML = `<div class="pl" id="pl">
    <div class="g-strip pl-wall" id="pw"></div>
    <div class="pl-meta"><h2 id="ptitle"></h2><p id="partist"></p></div>
    <div class="lyr" id="plyr" role="button" tabindex="0" aria-label="看整頁歌詞"></div>
    <div class="pl-prog"><div class="seek"><input class="range" id="pseek" type="range" min="0" max="1000" value="0" step="1" aria-label="進度"><span class="disc-rail" aria-hidden="true"><i class="disc"></i></span></div>
      <div class="pl-time"><span id="pcur">0:00</span><span id="pdur">0:00</span></div></div>
    <div class="pl-btns">
      <button class="pb" id="bmode" type="button"></button>
      <button class="pb" id="bprev" type="button" aria-label="上一首">${ICON.prev}</button>
      <button class="pb big" id="bplay" type="button" aria-label="播放"></button>
      <button class="pb" id="bnext" type="button" aria-label="下一首">${ICON.next}</button>
      <button class="pb" id="bqueue" type="button" aria-label="接下來">${ICON.queue}</button>
    </div>
    <div class="lyrfull" id="lf" hidden></div></div>`;
  const q = (id) => el.querySelector(`#${id}`) || slot.querySelector(`#${id}`);
  const seek = q('pseek');
  const setProg = (pct) => seek.parentElement.style.setProperty('--p', `${pct}%`); // 進度條和上面那張唱片一起吃
  let lyr = null; // {timed, rows}
  let lastRow = -2, fullRow = -2, touched = 0;
  let dragging = false;
  let queue = player.queue;
  const fx = mountFx(q('pl'));

  // 封面牆：左邊是播過的，右邊是接下來的。翻到哪張就播哪張
  const flow = coverflow(q('pw'), {
    count: queue.length, start: player.idx, loop: false, single: true, square: true, max: 330, fill: 0.8, cy: 0.47,
    html: (i) => `<span class="pl-cover" ${covers.at(crate.track(queue[i])?.coverId, 512)}></span>`,
    onMove: (d) => { fx.still(true); particles.flow(d); },
    onPick: (i) => { if (i !== player.idx) { sfx.select(); player.jump(i); } }, // 手一放開就換歌，不等滑到定位
    onSettle: () => { if (flow.sel !== player.idx) player.jump(flow.sel); hang(); },
    onOpen: () => { sfx.move(); queueSheet(); },
    onDown: () => { sfx.back(); goBack('music'); },
  });
  const hang = () => { fx.track(flow.card()?.querySelector('.pl-cover')); };
  function sync() { // 清單變了就重排；只是換首就轉過去
    if (player.queue !== queue || player.queue.length !== flow.n) { queue = player.queue; flow.reset(queue.length, player.idx); flow.n = queue.length; }
    else if (flow.sel !== player.idx || flow.busy) flow.go(player.idx, { instant: Math.abs(flow.sel - player.idx) > 6 });
  }
  flow.n = queue.length;

  function renderTrack() {
    const t = player.current;
    if (!t) return;
    q('ptitle').textContent = t.title;
    q('partist').textContent = t.artist;
    lyr = null; lastRow = fullRow = -2;
    const box = q('plyr');
    box.className = 'lyr';
    box.innerHTML = t.hasLrc ? '<p class="none">讀取歌詞…</p>' : '';
    q('lf').innerHTML = '';
    if (t.hasLrc) {
      const id = t.id;
      getLrc(t).then((p) => {
        if (player.current?.id !== id) return;
        lyr = p?.rows.length ? p : null;
        if (!lyr) { box.innerHTML = ''; return; }
        if (lyr.timed) renderLyric(true); else { box.className = 'lyr static'; box.innerHTML = lyr.rows.slice(0, 5).map((r) => `<p class="ln">${esc(r.main)}</p>`).join(''); }
        fullLyric();
      }).catch(() => { if (player.current?.id === id) box.innerHTML = '<p class="none">歌詞讀不到</p>'; });
    } else if (!q('lf').hidden) goBack('player');
    renderLike();
    renderState();
    renderTime();
  }
  // 正在唱的那句大而亮、翻譯琥珀色，上下各一句淡的
  function renderLyric(force) {
    if (!lyr || !lyr.timed) return;
    const rows = lyr.rows, i = rowAt(rows, player.audio.currentTime);
    if (i !== lastRow || force) {
      lastRow = i;
      const line = (r, cls) => (r ? `<p class="ln ${cls}">${esc(r.main) || '♪'}${r.sub.map((s) => `<span class="tr">${esc(s)}</span>`).join('')}</p>` : `<p class="ln ${cls}">&nbsp;</p>`);
      q('plyr').innerHTML = i < 0
        ? line(null, '') + line({ main: '♪', sub: [] }, 'now') + line(rows[0], '')
        : line(rows[i - 1], '') + line(rows[i], 'now') + line(rows[i + 1], '');
    }
    followFull(i);
  }
  // 整頁歌詞：點一句就跳到那裡；自己捲過就先不跟，三秒後再跟回來
  function fullLyric() {
    const f = q('lf');
    if (f.hidden || !lyr) return;
    f.innerHTML = `<div class="lf-in">${lyr.timed ? '' : '<p class="note">這份歌詞沒有時間，不會跟著歌走</p>'}${lyr.rows.map((r, i) => `<p class="ln" data-i="${i}">${esc(r.main) || '♪'}${r.sub.map((s) => `<span class="tr">${esc(s)}</span>`).join('')}</p>`).join('')}</div>`;
    fullRow = -2;
    if (lyr.timed) followFull(rowAt(lyr.rows, player.audio.currentTime), true);
  }
  function followFull(i, jump) {
    const f = q('lf');
    if (f.hidden || !lyr?.timed || (i === fullRow && !jump)) return;
    f.querySelector('.now')?.classList.remove('now');
    const p = f.querySelector(`[data-i="${i}"]`);
    p?.classList.add('now');
    if (p && (jump || performance.now() - touched > 3000)) f.scrollTo({ top: p.offsetTop - f.clientHeight * 0.4, behavior: jump ? 'auto' : 'smooth' });
    fullRow = i;
  }
  function openFull(on) {
    const f = q('lf');
    if (on === !f.hidden) return;
    f.hidden = !on;
    q('pl').classList.toggle('reading', on);
    if (on) { touched = 0; fullLyric(); }
  }
  const renderLike = () => { const on = crate.liked(player.current?.id); q('plike').innerHTML = on ? ICON.hearted : ICON.heart; q('plike').classList.toggle('hot', on); };
  function renderState() {
    q('bplay').innerHTML = player.playing ? ICON.pause : ICON.play;
    q('bplay').setAttribute('aria-label', player.playing ? '暫停' : '播放');
    q('bmode').innerHTML = ICON[player.mode];
    q('bmode').setAttribute('aria-label', MODE_LABEL[player.mode]);
    q('pl').classList.toggle('playing', player.playing);
    fx.state(player.playing);
  }
  function renderTime() {
    const a = player.audio;
    const d = isFinite(a.duration) && a.duration ? a.duration : (player.current?.duration || 0);
    const at = player.startAt || a.currentTime;
    if (!dragging) {
      const v = d ? Math.round((at / d) * 1000) : 0;
      seek.value = v;
      setProg(v / 10);
      q('pcur').textContent = fmtTime(at);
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
    player.seek((seek.value / 1000) * (player.audio.duration || 0));
    dragging = false;
    lastRow = -2;
  });
  q('bplay').onclick = () => { sfx.move(); player.toggle(); };
  q('bprev').onclick = () => { sfx.move(); player.prev(); };
  q('bnext').onclick = () => { sfx.move(); player.next(); };
  q('bmode').onclick = () => { sfx.select(); player.cycleMode(); toast(MODE_LABEL[player.mode]); };
  q('bqueue').onclick = () => { sfx.move(); queueSheet(); };
  q('plike').onclick = () => { sfx.select(); toast(crate.like(player.current.id) ? '加到喜歡的歌' : '取消喜歡'); };
  q('pmore').onclick = () => { sfx.move(); songMenu(player.current.id); };
  q('plyr').onclick = () => { if (lyr) { sfx.move(); go('player', { l: 1 }); } };
  const lf = q('lf');
  for (const ev of ['pointerdown', 'wheel']) lf.addEventListener(ev, () => { touched = performance.now(); }, { passive: true });
  lf.addEventListener('scroll', () => { if (touched && performance.now() - touched < 3000) touched = performance.now(); }, { passive: true });
  lf.onclick = (e) => {
    const p = e.target.closest('[data-i]');
    if (!p || !lyr?.timed) return;
    sfx.move();
    touched = 0;
    player.seek(lyr.rows[+p.dataset.i].t);
    renderLyric(true);
  };
  const onKey = (e) => {
    if (e.target.closest('input[type=search], input[type=text]')) return;
    if (e.key === ' ') { e.preventDefault(); player.toggle(); }
    else if (e.key === 'ArrowRight') player.seek(player.audio.currentTime + 10);
    else if (e.key === 'ArrowLeft') player.seek(player.audio.currentTime - 10);
  };
  document.addEventListener('keydown', onKey);
  const offs = [
    player.on((w) => {
      if (w === 'track') { sync(); renderTrack(); if (!flow.busy) hang(); }
      else if (w === 'queue') sync();
      else if (w === 'state') renderState();
      else if (w === 'time') renderTime();
    }),
    crate.on((w) => { if (w === 'likes' || w === 'merge') renderLike(); }),
  ];
  particles.scene('disc', () => {
    const s = q('pw').getBoundingClientRect(), v = $('sky').getBoundingClientRect(), m = q('ptitle').getBoundingClientRect(), b = q('pseek').getBoundingClientRect();
    return { x: s.left - v.left + s.width / 2, y: flow.ground - v.top + 22, r: s.width * 0.72, phi: 0.4, gain: 1.1, tint: 0.62, quiet: [s.left - v.left + 18, m.top - v.top + 2, s.right - v.left - 18, b.bottom - v.top + 60] };
  });
  renderTrack();
  hang();
  openFull(params.get('l') === '1');
  return {
    update(p) { openFull(p.get('l') === '1'); },
    unmount() { offs.forEach((f) => f()); fx.destroy(); flow.destroy(); document.removeEventListener('keydown', onKey); },
  };
}
