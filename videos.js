// 影片：串流平台式（照掌機設計稿 menu-v5-projector.html #video、F:\RG35XXSP\cairn\media.md）。
// 上方大預覽（選到的那部：來源、解析度、長度、看到哪），下方分列「繼續觀看／MV／影片」，點一下選、再點一下播。
// 播放器（#v=watch&w=<id>）蓋滿整個畫面：上方片名，下方進度與剩餘時間；2.5 秒沒碰自動藏起來。
// 點畫面叫出／藏起控制；兩側點兩下倒轉／快轉 10 秒；字幕可換；離開記住看到哪，回清單時排到「繼續觀看」第一個。
import { sfx } from './sfx.js?v=2612180017';
import { esc, toast, go, hashParams, fmtTime } from './ui.js?v=2612180017';
import { vault } from './vault.js?v=2612180017';
import { library } from './library.js?v=2612180017';
import { progress } from './progress.js?v=2612180017';
import { player } from './player.js?v=2612180017';

const SUB_STORE = 'mypocket.subLang';
const ui = { id: localStorage.getItem('mypocket.lastVideo') || '', scroll: 0 };
const res = (v) => (v.h >= 1000 ? '1080p' : v.h >= 700 ? '720p' : v.h ? `${v.h}p` : '');
const watched = (v) => { const p = progress.get('video', v.id); return p && p.pos > 5 && !p.done ? p.pos : 0; };

export function watchUrl(id) {
  const h = hashParams();
  h.set('v', 'watch');
  h.set('w', id);
  return `#${h}`;
}

// ---------------------------------------------------------------- 清單
export function mountList(el) {
  el.innerHTML = '<div class="scroll v-scroll" id="vsc"><div class="v-hero" id="vh"></div><div id="vrows"></div></div>';
  const sc = el.querySelector('#vsc');
  const hero = el.querySelector('#vh');
  const rowsEl = el.querySelector('#vrows');
  let all = [];

  function rows() {
    all = library.videos?.videos || [];
    const cont = all.filter((v) => v.ready && watched(v)).sort((a, b) => progress.get('video', b.id).at - progress.get('video', a.id).at);
    const groups = {};
    for (const v of all) (groups[v.group] = groups[v.group] || []).push(v);
    const out = [];
    if (cont.length) out.push({ nm: '繼續觀看', note: '上次看到一半的', items: cont });
    // 有資料夾的（MV）在前，散放的「影片」排最後
    const order = Object.entries(groups).sort((a, b) => (a[0] === '影片') - (b[0] === '影片'));
    for (const [g, items] of order) out.push({ nm: g, note: g === 'MV' ? 'MyCatch 抓的音樂影片' : '家裡的影片資料夾', items });
    return out;
  }
  function card(v, k) {
    const p = progress.get('video', v.id);
    const pct = p && v.duration ? Math.min(1, p.pos / v.duration) : 0;
    const img = v.coverId && vault.ticketNow() ? `<img src="${esc(vault.cover(v.coverId, 480))}" alt="" loading="lazy">` : `<span class="v-ph">${esc(v.title)}</span>`;
    return `<button class="v-card${v.id === ui.id ? ' on' : ''}${v.ready ? '' : ' wait'}" data-id="${v.id}" data-k="${k}" type="button">
      <span class="v-th">${img}<span class="v-dur mono">${v.ready ? fmtTime(v.duration) : '轉檔中'}</span>${pct > 0 && !p.done ? `<i style="width:${pct * 100}%"></i>` : ''}</span>
      <span class="v-nm">${esc(v.title)}</span></button>`;
  }
  function renderHero(rs) {
    const first = rs?.[0]?.items.find((x) => x.ready);
    const v = all.find((x) => x.id === ui.id) || first || all.find((x) => x.ready) || all[0];
    if (!v) { hero.innerHTML = ''; return; }
    ui.id = v.id;
    const pos = watched(v);
    const bg = v.coverId && vault.ticketNow() ? `style="background-image:url('${esc(vault.cover(v.coverId, 720))}')"` : '';
    hero.innerHTML = `<div class="v-hbg" ${bg}></div>
      <div class="v-hin">
        <div class="v-meta"><span class="v-src">${esc(v.group)}</span>${res(v) ? `<span>${res(v)}</span>` : ''}<span class="mono">${fmtTime(v.duration)}</span>${v.subs.length ? `<span>字幕 ${v.subs.map((s) => esc(s.name)).join('・')}</span>` : ''}</div>
        <h2>${esc(v.title)}</h2>
        <p>${esc([v.artist, v.year].filter(Boolean).join('・')) || '從家裡串流播放'}</p>
        ${pos ? `<div class="v-pos"><i><b style="width:${(pos / v.duration) * 100}%"></b></i><span class="mono">看到 ${fmtTime(pos)}</span></div>` : ''}
        <div class="v-acts">${v.ready ? `<button class="btn primary" id="vplay" type="button">${pos ? '繼續播放' : '播放'}</button>${pos ? '<button class="btn" id="vfrom0" type="button">從頭</button>' : ''}`
    : '<span class="v-waitnote">這部還在家裡轉成手機格式，轉好就能看</span>'}</div>
      </div>`;
    hero.querySelector('#vplay')?.addEventListener('click', () => play(v));
    hero.querySelector('#vfrom0')?.addEventListener('click', () => { progress.set('video', v.id, { pos: 0, dur: v.duration }, true); play(v); });
  }
  function render() {
    if (!library.videos) {
      hero.innerHTML = '';
      rowsEl.innerHTML = `<div class="empty">${library.error.videos ? `${esc(library.error.videos)}<br>` : ''}${vault.key ? '正在向家裡拿影片清單…' : '還沒有入口鑰匙，請到「設定」貼上。'}</div>`;
      return;
    }
    const rs = rows();
    renderHero(rs);
    rowsEl.innerHTML = rs.length ? rs.map((r, k) => `<section class="v-row"><h3>${esc(r.nm)}<small>${esc(r.note)}　${r.items.length} 部</small></h3>
      <div class="v-line" data-r="${k}">${r.items.map((v, j) => card(v, j)).join('')}</div></section>`).join('') : '<div class="empty">家裡的影片資料夾是空的</div>';
    rowsEl.querySelectorAll('.v-card.on').forEach((c) => { const l = c.parentElement; l.scrollLeft = c.offsetLeft - (l.clientWidth - c.offsetWidth) / 2; });
  }
  function play(v) {
    if (!v.ready) { toast('這部還在家裡轉成手機格式'); return; }
    sfx.launch();
    localStorage.setItem('mypocket.lastVideo', v.id);
    ui.scroll = sc.scrollTop;
    location.hash = watchUrl(v.id).slice(1);
  }
  rowsEl.addEventListener('click', (e) => {
    const c = e.target.closest('.v-card');
    if (!c) return;
    const v = all.find((x) => x.id === c.dataset.id);
    if (!v) return;
    if (v.id === ui.id && v.ready) { play(v); return; }
    sfx.move();
    ui.id = v.id;
    localStorage.setItem('mypocket.lastVideo', v.id);
    rowsEl.querySelectorAll('.v-card').forEach((x) => x.classList.toggle('on', x.dataset.id === v.id));
    renderHero();
    sc.scrollTo({ top: 0, behavior: 'smooth' });
  });
  const off = library.on((k) => { if (k === 'videos') render(); });
  const offP = progress.on(() => render());
  render();
  sc.scrollTop = ui.scroll;
  library.load('videos');
  progress.load();
  vault.ensureTicket().then(() => { if (!hero.querySelector('.v-hbg[style]')) render(); }).catch(() => {});
  return () => { off(); offP(); ui.scroll = sc.scrollTop; };
}

// ---------------------------------------------------------------- 播放器
export function mountPlayer(el) {
  el.innerHTML = '<div class="vp"><div class="empty">準備播放…</div></div>';
  let cleanup = () => {};
  let dead = false;
  (async () => {
    const id = hashParams().get('w');
    if (!library.videos) await library.load('videos');
    const v = library.videos?.videos.find((x) => x.id === id);
    if (dead) return;
    if (!v || !v.ready) {
      el.innerHTML = `<div class="vp"><div class="empty">${v ? '這部還在家裡轉成手機格式' : '找不到這部影片'}<br><br><button class="btn" id="vpx" type="button">回影片</button></div></div>`;
      el.querySelector('#vpx').onclick = () => go('videos');
      return;
    }
    await vault.ensureTicket(3 * 3600e3).catch(() => {});
    if (dead) return;
    cleanup = playerView(el, v);
  })().catch((e) => { el.innerHTML = `<div class="vp"><div class="empty">${esc(e.message)}</div></div>`; });
  return () => { dead = true; cleanup(); };
}

function playerView(el, v) {
  // 音樂在放就先停（只有一個喇叭）
  if (player.playing) { player.wantPlay = false; player.audio.pause(); player.save(); }
  el.innerHTML = `<div class="vp" id="vp">
    <video id="vv" playsinline preload="auto" webkit-playsinline></video>
    <div class="vp-fx" id="vfx"></div>
    <div class="vp-ui" id="vui">
      <div class="vp-top"><button class="back" id="vback" type="button"><i></i>影片</button>
        <div class="vp-tt"><b>${esc(v.title)}</b><span>${esc([v.artist, v.group, res(v)].filter(Boolean).join('・'))}</span></div></div>
      <button class="vp-big" id="vbig" type="button" aria-label="播放"><i class="ico-play"></i></button>
      <div class="vp-bot">
        <input class="range" type="range" id="vseek" min="0" max="1000" value="0" aria-label="播放進度">
        <div class="vp-time mono"><span id="vcur">0:00</span><span id="vleft">-0:00</span></div>
        <div class="vp-btns">
          <button class="btn small" id="vrw" type="button">⟲ 10</button>
          <button class="btn small" id="vpp" type="button"><i class="ico-pause"></i></button>
          <button class="btn small" id="vff" type="button">10 ⟳</button>
          <button class="btn small" id="vsub" type="button">字幕</button>
          <button class="btn small" id="vfs" type="button">全螢幕</button>
        </div>
      </div>
    </div>
  </div>`;
  const $ = (id) => el.querySelector(`#${id}`);
  const video = $('vv');
  const uiEl = $('vui');
  const saved = progress.get('video', v.id);
  let startAt = saved && !saved.done && saved.pos > 5 && saved.pos < v.duration - 10 ? saved.pos : 0;
  video.src = vault.media(`/m/video/${v.id}`);
  let hideT, saveT, seeking = false, retried = 0;
  const ac = new AbortController(); // 離開時把影片的事件全部拆掉（清掉 src 也會發事件）

  // ---- 控制列：2.5 秒沒碰自動藏 ----
  const showUi = (stay = false) => {
    uiEl.classList.add('on');
    clearTimeout(hideT);
    if (!stay && !video.paused) hideT = setTimeout(() => uiEl.classList.remove('on'), 2500);
  };
  const fx = (html) => { const f = $('vfx'); f.innerHTML = html; f.classList.remove('go'); void f.offsetWidth; f.classList.add('go'); };
  function paintTime() {
    const d = video.duration || v.duration || 0;
    $('vcur').textContent = fmtTime(video.currentTime);
    $('vleft').textContent = `-${fmtTime(Math.max(0, d - video.currentTime))}`;
    if (!seeking && d) {
      $('vseek').value = Math.round((video.currentTime / d) * 1000);
      $('vseek').style.setProperty('--p', `${(video.currentTime / d) * 100}%`);
    }
  }
  function paintPlay() {
    const ico = video.paused ? 'ico-play' : 'ico-pause';
    $('vpp').innerHTML = `<i class="${ico}"></i>`;
    $('vbig').innerHTML = `<i class="${ico}"></i>`;
    $('vbig').setAttribute('aria-label', video.paused ? '播放' : '暫停');
    el.querySelector('.vp').classList.toggle('paused', video.paused);
  }
  function save(now = false) {
    if (!video.duration) return;
    const done = video.currentTime > video.duration - 8;
    progress.set('video', v.id, { pos: done ? 0 : Math.floor(video.currentTime), dur: Math.round(video.duration), done: done ? 1 : 0 }, now);
  }
  const toggle = () => { if (video.paused) video.play().catch(() => toast('點一下播放鍵開始')); else video.pause(); };
  const skip = (s) => {
    video.currentTime = Math.max(0, Math.min((video.duration || 0) - 0.5, video.currentTime + s));
    fx(`<span class="${s < 0 ? 'l' : 'r'}">${s < 0 ? '◀◀' : '▶▶'} ${Math.abs(s)} 秒</span>`);
    sfx.move();
  };

  // ---- 字幕：家裡給 VTT，做成 blob 掛上去（同來源才不會被擋） ----
  let subIdx = -1;
  const subUrls = [];
  async function loadSubs() {
    for (const s of v.subs) {
      try {
        const r = await vault.api(`/api/videos/sub/${v.id}?lang=${encodeURIComponent(s.lang)}`, { raw: true });
        if (!r.ok) continue;
        const u = URL.createObjectURL(new Blob([await r.text()], { type: 'text/vtt' }));
        subUrls.push(u);
        const t = document.createElement('track');
        t.kind = 'subtitles';
        t.label = s.name;
        t.srclang = s.lang;
        t.src = u;
        video.appendChild(t);
      } catch { /* 沒字幕照樣播 */ }
    }
    const want = localStorage.getItem(SUB_STORE) ?? 'zh-TW';
    setSub(v.subs.findIndex((s) => s.lang === want));
  }
  function setSub(k) {
    subIdx = k;
    [...video.textTracks].forEach((t, i) => { t.mode = i === k ? 'showing' : 'disabled'; });
    $('vsub').textContent = k >= 0 ? v.subs[k]?.name || '字幕' : '無字幕';
    $('vsub').setAttribute('aria-label', k >= 0 ? `字幕：${v.subs[k]?.name}，點一下換` : '字幕關閉，點一下打開');
    $('vsub').classList.toggle('on', k >= 0);
  }
  $('vsub').hidden = !v.subs.length;
  $('vsub').onclick = () => {
    const k = subIdx + 1 >= v.subs.length ? -1 : subIdx + 1;
    setSub(k);
    localStorage.setItem(SUB_STORE, k >= 0 ? v.subs[k].lang : 'off');
    sfx.select();
    showUi();
  };

  // ---- 影片事件 ----
  video.addEventListener('loadedmetadata', () => { if (startAt) { video.currentTime = startAt; fx(`<span>從 ${fmtTime(startAt)} 接著看</span>`); startAt = 0; } paintTime(); }, { signal: ac.signal });
  video.addEventListener('timeupdate', () => { paintTime(); clearTimeout(saveT); saveT = setTimeout(() => save(), 4000); }, { signal: ac.signal });
  video.addEventListener('play', () => { paintPlay(); showUi(); }, { signal: ac.signal });
  video.addEventListener('pause', () => { paintPlay(); showUi(true); save(true); }, { signal: ac.signal });
  video.addEventListener('ended', () => { save(true); fx('<span>播完了</span>'); }, { signal: ac.signal });
  video.addEventListener('error', async () => {
    if (retried++ >= 2) { toast('影片播不了，可能家裡離線', true); return; }
    const at = video.currentTime;
    await vault.refreshOrigin();
    vault.dropTicket();
    await vault.ensureTicket().catch(() => {});
    startAt = at;
    video.src = vault.media(`/m/video/${v.id}`);
    video.play().catch(() => {});
  }, { signal: ac.signal });

  // ---- 手勢：點一下叫出／藏起；兩側點兩下 ±10 秒 ----
  let lastTap = 0, tapT;
  $('vp').addEventListener('click', (e) => {
    if (e.target.closest('button, input')) return;
    const r = el.getBoundingClientRect();
    const x = (e.clientX - r.left) / r.width;
    const now = Date.now();
    if (now - lastTap < 300 && (x < 0.35 || x > 0.65)) { clearTimeout(tapT); lastTap = 0; skip(x < 0.35 ? -10 : 10); showUi(); return; }
    lastTap = now;
    clearTimeout(tapT);
    tapT = setTimeout(() => { if (uiEl.classList.contains('on')) { clearTimeout(hideT); uiEl.classList.remove('on'); } else showUi(video.paused); }, 260);
  });
  $('vbig').onclick = () => { toggle(); showUi(); };
  $('vpp').onclick = () => { toggle(); showUi(); };
  $('vrw').onclick = () => { skip(-10); showUi(); };
  $('vff').onclick = () => { skip(10); showUi(); };
  $('vseek').addEventListener('input', () => { seeking = true; const d = video.duration || 0; $('vcur').textContent = fmtTime((+$('vseek').value / 1000) * d); showUi(true); });
  $('vseek').addEventListener('change', () => { const d = video.duration || 0; video.currentTime = (+$('vseek').value / 1000) * d; seeking = false; showUi(); });
  $('vfs').onclick = () => {
    const box = $('vp');
    if (document.fullscreenElement || document.webkitFullscreenElement) (document.exitFullscreen || document.webkitExitFullscreen).call(document);
    else if (box.requestFullscreen) box.requestFullscreen().catch(() => video.webkitEnterFullscreen?.());
    else if (box.webkitRequestFullscreen) box.webkitRequestFullscreen();
    else video.webkitEnterFullscreen?.(); // iPhone：只有影片本身能全螢幕（用系統播放器，字幕照樣有）
  };
  $('vback').onclick = () => { sfx.back(); go('videos'); };
  const onKey = (e) => {
    if (e.target.closest('input')) return;
    if (e.key === ' ' || e.key === 'Enter') { e.preventDefault(); toggle(); showUi(); }
    else if (e.key === 'ArrowLeft') { e.preventDefault(); skip(-10); showUi(); }
    else if (e.key === 'ArrowRight') { e.preventDefault(); skip(10); showUi(); }
    else if (e.key === 'PageUp') { e.preventDefault(); skip(-60); showUi(); }
    else if (e.key === 'PageDown') { e.preventDefault(); skip(60); showUi(); }
  };
  document.addEventListener('keydown', onKey);
  const onHide = () => { if (document.visibilityState === 'hidden') save(true); };
  document.addEventListener('visibilitychange', onHide);

  paintPlay();
  showUi(true);
  loadSubs();
  video.play().catch(() => { paintPlay(); showUi(true); }); // iPhone 從點擊進來通常允許直接播
  window.__watch = { video, skip, setSub: (k) => setSub(k) };
  return () => {
    save(true);
    ac.abort();
    clearTimeout(hideT); clearTimeout(saveT); clearTimeout(tapT);
    document.removeEventListener('keydown', onKey);
    document.removeEventListener('visibilitychange', onHide);
    video.pause();
    video.removeAttribute('src');
    video.load();
    subUrls.forEach((u) => URL.revokeObjectURL(u));
    delete window.__watch;
  };
}
