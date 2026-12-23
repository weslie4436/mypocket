// 影片：串流平台式，大預覽＋分列。點哪部就從上次看到的地方播。
// 播放器（#v=watch&w=<id>）蓋滿整個畫面，控制全在下緣：返回、退 10 秒、播放、進 10 秒、更多（字幕、從頭、全螢幕）。
// 點畫面叫出／藏起控制；兩側點兩下倒轉／快轉 10 秒；MV 播完自動接下一部；離開記住看到哪。
import { sfx } from './sfx.js?v=2612230933';
import { esc, toast, go, goBack, fmtTime, menu, clamp } from './ui.js?v=2612230933';
import { vault } from './vault.js?v=2612230933';
import { library } from './library.js?v=2612230933';
import { progress } from './progress.js?v=2612230933';
import { player } from './player.js?v=2612230933';
import { covers } from './covers.js?v=2612230933';
import { mender } from './mend.js?v=2612230933';
import { particles } from './particles.js?v=2612230933';
import { ICON } from './icons.js?v=2612230933';

const SUB_STORE = 'mypocket.subLang';
const LAST = 'mypocket.lastVideo';
const CHAIN = 'MV'; // 這一類播完自動接下一部
const ui = { scroll: 0, x: {} };
const watched = (v) => { const p = progress.get('video', v.id); return p && p.pos > 5 && !p.done ? p.pos : 0; };
const seenAt = (v) => progress.get('video', v.id)?.at || 0;
const line2 = (v) => [v.artist, v.year].filter(Boolean).join('・');

// 每天換一部當預覽（沒有看到一半的時候），不會永遠是同一部
function pickHero(all) {
  const ready = all.filter((v) => v.ready);
  const half = ready.filter(watched).sort((a, b) => seenAt(b) - seenAt(a))[0];
  if (half) return half;
  const day = Math.floor((Date.now() + 8 * 3600e3) / 86400e3);
  return ready.length ? ready[(day * 7) % ready.length] : null;
}

// ---------------------------------------------------------------- 清單
export function mountList(el) {
  el.innerHTML = '<div class="scroll v-scroll" id="vsc"><div id="vh"></div><div id="vrows"></div></div>';
  const sc = el.querySelector('#vsc'), hero = el.querySelector('#vh'), rows = el.querySelector('#vrows');
  let all = [];
  function groups(top) {
    const out = [], half = all.filter((v) => v.ready && v !== top && watched(v)).sort((a, b) => seenAt(b) - seenAt(a));
    if (half.length) out.push(['看到一半', half]); // 最近那部已經在上面的大預覽
    const m = new Map();
    for (const v of all) { if (!m.has(v.group)) m.set(v.group, []); m.get(v.group).push(v); }
    // 有資料夾的（MV）在前，散放的「影片」排最後；還在轉檔的排在那一列的後面
    for (const [g, items] of [...m].sort((a, b) => (a[0] === '影片') - (b[0] === '影片'))) out.push([g, items.slice().sort((a, b) => b.ready - a.ready)]);
    return out;
  }
  function card(v) {
    const p = progress.get('video', v.id), pct = p && v.duration && !p.done ? Math.min(1, p.pos / v.duration) : 0;
    return `<button class="v-card${v.ready ? '' : ' wait'}" data-id="${v.id}" type="button">
      <span class="v-th">${v.coverId ? `<i class="v-im" ${covers.at(v.coverId, 512)}></i>` : `<span class="v-ph">${esc(v.title)}</span>`}<span class="v-dur mono">${v.ready ? fmtTime(v.duration) : '轉檔中'}</span>${pct > 0 ? `<b style="width:${pct * 100}%"></b>` : ''}</span>
      <span class="v-nm">${esc(v.title)}</span><small>${esc(v.artist || '')}</small></button>`;
  }
  function render() {
    all = library.videos?.videos || [];
    if (!library.videos) {
      hero.innerHTML = '';
      rows.innerHTML = `<div class="empty">${library.error.videos ? `${esc(library.error.videos)}<br>` : ''}${vault.key ? '正在向家裡拿影片清單…' : '還沒有入口鑰匙，請到「設定」貼上'}</div>`;
      return;
    }
    const v = pickHero(all);
    if (v) {
      const pos = watched(v);
      hero.innerHTML = `<button class="v-hero" data-id="${v.id}" type="button"><i class="v-hbg" ${covers.at(v.coverId, 720)}></i>
        <span class="v-play">${ICON.play}</span><span class="v-hin"><b>${esc(v.title)}</b><small>${esc(line2(v))}</small>${pos ? `<i class="v-pos"><b style="width:${(pos / v.duration) * 100}%"></b></i>` : ''}</span></button>`;
    } else hero.innerHTML = '';
    rows.innerHTML = groups(v).map(([nm, items]) => `<section class="v-row"><h3>${esc(nm)}</h3><div class="v-line" data-g="${esc(nm)}">${items.map(card).join('')}</div></section>`).join('') || '<div class="empty">家裡的影片資料夾是空的</div>';
    rows.querySelectorAll('.v-line').forEach((l) => { l.scrollLeft = ui.x[l.dataset.g] || 0; });
    covers.fillLazy(el);
  }
  sc.addEventListener('click', (e) => {
    const b = e.target.closest('[data-id]'), v = b && all.find((x) => x.id === b.dataset.id);
    if (!v) return;
    if (!v.ready) { sfx.move(); toast('這部還在家裡轉成手機格式'); return; }
    sfx.launch();
    go('watch', { w: v.id }, { from: (b.querySelector('.v-th') || b).getBoundingClientRect() });
  });
  const off = library.on((k) => { if (k === 'videos') render(); });
  const offP = progress.on(render);
  render();
  sc.scrollTop = ui.scroll;
  library.load('videos');
  progress.load();
  particles.scene('dust', () => ({ gain: 0.6, tint: 0.1 }));
  return () => { off(); offP(); ui.scroll = sc.scrollTop; rows.querySelectorAll('.v-line').forEach((l) => { ui.x[l.dataset.g] = l.scrollLeft; }); };
}

// ---------------------------------------------------------------- 播放器
export function mountPlayer(el, { params }) {
  el.innerHTML = '<div class="vp"><div class="empty">準備播放…</div></div>';
  particles.scene('dust', () => ({ gain: 0 }));
  let view = null, dead = false;
  const find = (id) => library.videos?.videos.find((x) => x.id === id);
  const say = (text) => { // 還沒好、或播不了：說一句，留一顆鍵可以回去
    if (dead || view) return;
    el.innerHTML = `<div class="vp"><div class="empty">${esc(text)}<br><br><button class="btn" id="vpx" type="button">回影片</button></div></div>`;
    el.querySelector('#vpx').onclick = () => goBack('videos');
  };
  const slow = setTimeout(() => say('還在向家裡拿影片，再等一下'), 5000);
  (async () => {
    if (!library.videos) await library.ready('videos'); // 有清單就不要停，下面說的「同步」才成立
    const v = find(params.get('w'));
    if (dead) return;
    if (!v?.ready) throw new Error(v ? '這部還在家裡轉成手機格式' : library.videos ? '找不到這部影片' : library.error.videos || '連不到家裡');
    // 票先備好才播得了；票夠久就同步往下走，iPhone 才認得這是手指點出來的播放
    if (!vault.ticketNow()) await vault.ensureTicket().catch(() => {});
    if (dead) return;
    view = playerView(el, v);
    vault.ensureTicket(3 * 3600e3).catch(() => {});
  })().catch((e) => say(e.message)).finally(() => clearTimeout(slow));
  return { update(p) { const v = find(p.get('w')); if (v && view) view.load(v); }, unmount() { dead = true; clearTimeout(slow); view?.destroy(); } };
}

function playerView(el, first) {
  if (player.playing) { player.wantPlay = false; player.audio.pause(); player.save(); } // 只有一個喇叭：音樂先停
  el.innerHTML = `<div class="vp" id="vp">
    <video id="vv" playsinline webkit-playsinline preload="auto"></video>
    <div class="vp-fx" id="vfx"></div>
    <div class="vp-ui" id="vui"><div class="vp-bot">
      <div class="vp-tt"><b id="vt"></b><span id="vs"></span></div>
      <input class="range" type="range" id="vseek" min="0" max="1000" value="0" aria-label="播放進度">
      <div class="vp-time mono"><span id="vcur">0:00</span><span id="vleft">-0:00</span></div>
      <div class="vp-btns">
        <button class="pb" id="vback" type="button" aria-label="返回">${ICON.back}</button>
        <button class="pb" id="vrw" type="button" aria-label="倒轉 10 秒">${ICON.back10}</button>
        <button class="pb big" id="vpp" type="button" aria-label="播放"></button>
        <button class="pb" id="vff" type="button" aria-label="快轉 10 秒">${ICON.fwd10}</button>
        <button class="pb" id="vmore" type="button" aria-label="更多">${ICON.more}</button>
      </div></div></div></div>`;
  const $ = (id) => el.querySelector(`#${id}`);
  const video = $('vv'), uiEl = $('vui'), seek = $('vseek');
  const ac = new AbortController(); // 離開時把影片的事件全部拆掉（清掉 src 也會發事件）
  const on = (ev, fn) => video.addEventListener(ev, fn, { signal: ac.signal });
  let v = null, startAt = 0, seeking = false, subIdx = -1, subUrls = [];
  let hideT, saveT, tapT, lastTap = 0;

  // ---- 換片：同一個 <video> 換 src，iPhone 才能自動接下一部
  function load(next) {
    if (v?.id === next.id) return;
    if (v) save(true);
    v = next;
    localStorage.setItem(LAST, v.id);
    mend.reset();
    const p = progress.get('video', v.id);
    startAt = p && !p.done && p.pos > 5 && p.pos < v.duration - 10 ? p.pos : 0;
    $('vt').textContent = v.title;
    $('vs').textContent = line2(v);
    dropSubs();
    video.src = vault.media(`/m/video/${v.id}`);
    video.play().catch(() => { paintPlay(); showUi(true); });
    paintTime();
    loadSubs(v);
  }
  const nextOf = () => {
    const list = (library.videos?.videos || []).filter((x) => x.ready && x.group === v.group), i = list.findIndex((x) => x.id === v.id);
    return list.length > 1 ? list[(i + 1) % list.length] : null;
  };
  const swap = (n) => go('watch', { w: n.id }, { replace: true }); // 網址跟著換；mountPlayer.update 會叫 load

  // ---- 控制列：2.8 秒沒碰自動藏 ----
  const showUi = (stay = false) => {
    uiEl.classList.add('on');
    clearTimeout(hideT);
    if (!stay && !video.paused) hideT = setTimeout(() => uiEl.classList.remove('on'), 2800);
  };
  const flash = (html) => { const f = $('vfx'); f.innerHTML = html; f.classList.remove('go'); void f.offsetWidth; f.classList.add('go'); };
  const dur = () => video.duration || v.duration || 0;
  function paintTime() {
    const d = dur(), t = seeking ? (seek.value / 1000) * d : video.currentTime;
    $('vcur').textContent = fmtTime(t);
    $('vleft').textContent = `-${fmtTime(Math.max(0, d - t))}`;
    if (!seeking && d) seek.value = Math.round((t / d) * 1000);
    seek.style.setProperty('--p', `${seek.value / 10}%`);
  }
  function paintPlay() {
    $('vpp').innerHTML = video.paused ? ICON.play : ICON.pause;
    $('vpp').setAttribute('aria-label', video.paused ? '播放' : '暫停');
  }
  function save(now = false) {
    if (!video.duration) return;
    const done = video.currentTime > video.duration - 8;
    progress.set('video', v.id, { pos: done ? 0 : Math.floor(video.currentTime), dur: Math.round(video.duration), done: done ? 1 : 0 }, now);
  }
  const toggle = () => { if (video.paused) video.play().catch(() => toast('點一下播放鍵開始')); else video.pause(); };
  const skip = (s) => {
    video.currentTime = clamp(video.currentTime + s, 0, Math.max(0, dur() - 0.5));
    flash(`<span class="${s < 0 ? 'l' : 'r'}">${s < 0 ? '−' : '+'}${Math.abs(s)} 秒</span>`);
    sfx.move();
  };

  // ---- 字幕：家裡給 VTT，做成 blob 掛上去（同來源才不會被擋） ----
  function dropSubs() { video.querySelectorAll('track').forEach((t) => t.remove()); subUrls.forEach((u) => URL.revokeObjectURL(u)); subUrls = []; subIdx = -1; }
  async function loadSubs(of) {
    for (const s of of.subs) {
      try {
        const r = await vault.sure(`/api/videos/sub/${of.id}?lang=${encodeURIComponent(s.lang)}`, { raw: true }, () => v === of && !ac.signal.aborted);
        if (!r.ok) continue;
        const text = await r.text();
        if (v !== of || ac.signal.aborted) return;
        const u = URL.createObjectURL(new Blob([text], { type: 'text/vtt' }));
        subUrls.push(u);
        video.appendChild(Object.assign(document.createElement('track'), { kind: 'subtitles', label: s.name, srclang: s.lang, src: u }));
      } catch { /* 沒字幕照樣播 */ }
    }
    if (v !== of || ac.signal.aborted) return;
    const want = localStorage.getItem(SUB_STORE) ?? 'zh-TW';
    setSub(of.subs.findIndex((s) => s.lang === want));
  }
  function setSub(k) { subIdx = k; for (const t of video.textTracks) t.mode = k >= 0 && t.language === v.subs[k].lang ? 'showing' : 'disabled'; }

  // ---- 影片事件 ----
  on('loadedmetadata', () => { if (startAt) { video.currentTime = startAt; flash(`<span>從 ${fmtTime(startAt)} 接著看</span>`); startAt = 0; } paintTime(); });
  on('timeupdate', () => { paintTime(); if (!saveT) saveT = setTimeout(() => { saveT = 0; save(); }, 5000); });
  let want = true; // 使用者想不想看。斷線時瀏覽器會自己變成暫停，那個不算
  on('play', () => { want = true; paintPlay(); showUi(); });
  on('pause', () => { if (!video.error) want = false; paintPlay(); showUi(true); save(true); });
  on('ended', () => {
    save(true);
    const n = v.group === CHAIN && nextOf();
    if (n) { flash(`<span>接著播　${esc(n.title)}</span>`); swap(n); } else showUi(true);
  });
  const mend = mender(video, { // 斷線、換網址、票過期：自己接回來
    path: () => `/m/video/${v.id}`,
    at: (sec) => { startAt = sec; },
    want: () => want,
    fail: () => toast('影片播不了，可能家裡離線', true),
  }, ac.signal);

  // ---- 手勢：點一下叫出／藏起；兩側點兩下 ±10 秒 ----
  $('vp').addEventListener('click', (e) => {
    if (e.target.closest('button, input')) return;
    const r = el.getBoundingClientRect(), x = (e.clientX - r.left) / r.width, now = Date.now();
    if (now - lastTap < 300 && (x < 0.38 || x > 0.62)) { clearTimeout(tapT); lastTap = 0; skip(x < 0.38 ? -10 : 10); return; }
    lastTap = now;
    clearTimeout(tapT);
    tapT = setTimeout(() => { if (uiEl.classList.contains('on')) { clearTimeout(hideT); uiEl.classList.remove('on'); } else showUi(video.paused); }, 240);
  });
  $('vpp').onclick = () => { toggle(); showUi(); };
  $('vrw').onclick = () => { skip(-10); showUi(); };
  $('vff').onclick = () => { skip(10); showUi(); };
  $('vback').onclick = () => { sfx.back(); goBack('videos'); };
  seek.addEventListener('input', () => { seeking = true; paintTime(); showUi(true); });
  seek.addEventListener('change', () => { video.currentTime = (seek.value / 1000) * dur(); seeking = false; showUi(); });
  $('vmore').onclick = async () => {
    sfx.move();
    showUi(true);
    const subs = v.subs.map((s, i) => ({ label: `字幕：${s.name}`, value: `s${i}`, on: i === subIdx }));
    const n = nextOf();
    const pick = await menu(`<span class="tx"><b>${esc(v.title)}</b></span>`, [
      { label: '從頭播放', value: 'top', icon: ICON.prev },
      n && { label: '下一部', value: 'next', icon: ICON.next },
      { label: '全螢幕', value: 'full', icon: ICON.full },
      ...subs, subs.length && { label: '不要字幕', value: 's-1', on: subIdx < 0 },
    ]);
    showUi();
    if (pick === 'top') { video.currentTime = 0; video.play().catch(() => {}); }
    else if (pick === 'next') swap(n);
    else if (pick === 'full') fullscreen();
    else if (pick) { const k = +pick.slice(1); setSub(k); localStorage.setItem(SUB_STORE, k >= 0 ? v.subs[k].lang : 'off'); }
  };
  function fullscreen() {
    const box = $('vp');
    if (document.fullscreenElement || document.webkitFullscreenElement) (document.exitFullscreen || document.webkitExitFullscreen).call(document);
    else if (box.requestFullscreen) box.requestFullscreen().catch(() => video.webkitEnterFullscreen?.());
    else if (box.webkitRequestFullscreen) box.webkitRequestFullscreen();
    else video.webkitEnterFullscreen?.(); // iPhone：只有影片本身能全螢幕（用系統播放器，字幕照樣有）
  }
  const onKey = (e) => {
    if (e.target.closest('input')) return;
    const k = { ' ': toggle, Enter: toggle, ArrowLeft: () => skip(-10), ArrowRight: () => skip(10) }[e.key];
    if (k) { e.preventDefault(); k(); showUi(); }
  };
  document.addEventListener('keydown', onKey);
  const onHide = () => { if (document.visibilityState === 'hidden') save(true); };
  document.addEventListener('visibilitychange', onHide);

  load(first);
  paintPlay();
  showUi(true);
  window.__watch = { video, skip, setSub, get id() { return v.id; } };
  return {
    load,
    destroy() {
      save(true);
      ac.abort();
      for (const t of [hideT, saveT, tapT]) clearTimeout(t);
      document.removeEventListener('keydown', onKey);
      document.removeEventListener('visibilitychange', onHide);
      video.pause();
      dropSubs();
      video.removeAttribute('src');
      video.load();
      delete window.__watch;
    },
  };
}
