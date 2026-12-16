// 閱讀器（#v=read&b=<id>）。照掌機（F:\RG35XXSP\cairn\books.md、launcher/src/booktext.c）搬到手機直拿。
//
// 文字書：一段一行的文字，在這台即時排版。
//   字級小中大；行距 1.72 倍；內文首行縮兩字；標題粗、大一號、左邊一條線、不孤零零留在頁底；圖說小一號、淡色、左邊細線。
//   內文寬取整數個字並置中；句讀可凸出邊界（hanging-punctuation）、避頭尾（line-break: strict）。
//   分頁用 CSS 多欄（一欄＝一頁），翻頁＝整排往旁邊移一頁寬。舊頁先收、新頁再推進來（兩頁不疊）。
//   讀到哪記「第幾個字」：換字級、轉橫拿都不會跑掉。頁首左＝所在章、右＝頁數；底部細線兼進度。
// 圖頁書（漫畫）：右翻書點左邊／往右滑＝下一頁（和 FamiBook 一樣），新頁從翻的方向滑進來。
//   整頁：整頁縮進螢幕。半頁：填滿螢幕，分兩段看（直拿時是左右兩半、右翻書右半先；橫拿時上下兩半）。
// 點中間叫出控制列：書架、目錄（文字書）、字級／顯示方式、跳頁。
import { sfx } from './sfx.js?v=2612161709';
import { esc, toast, go, hashParams, wait } from './ui.js?v=2612161709';
import { vault } from './vault.js?v=2612161709';
import { library } from './library.js?v=2612161709';
import { progress } from './progress.js?v=2612161709';

const SIZES = [17, 19, 22];
const SIZE_NAMES = ['小', '中', '大'];
const SIZE_STORE = 'mypocket.readSize';
const MODE_STORE = 'mypocket.readMode';

export function mount(el) {
  el.innerHTML = '<div class="rd"><div class="empty">打開書…</div></div>';
  let cleanup = () => {};
  let dead = false;
  (async () => {
    const id = hashParams().get('b');
    if (!library.books) await library.load('books');
    const b = library.books?.books.find((x) => x.id === id);
    if (dead) return;
    if (!b) {
      el.innerHTML = `<div class="rd"><div class="empty">${library.error.books ? esc(library.error.books) : '找不到這本書'}<br><br>
        <button class="btn" type="button" id="rdx">回書架</button></div></div>`;
      el.querySelector('#rdx').onclick = () => go('books');
      return;
    }
    try { await vault.ensureTicket(); } catch { /* 下面載入時會報錯 */ }
    if (dead) return;
    cleanup = b.type === 'text' ? await textReader(el, b) : pageReader(el, b);
  })().catch((e) => { el.innerHTML = `<div class="rd"><div class="empty">${esc(e.message)}</div></div>`; });
  return () => { dead = true; cleanup(); };
}

// ---------------------------------------------------------------- 共用外框
function frame(el, b, kind) {
  el.innerHTML = `<div class="rd" data-kind="${kind}">
    <div class="rd-head"><span class="rd-ch" id="rch"></span><span class="rd-pg" id="rpg"></span></div>
    <div class="rd-body" id="rbody"></div>
    <div class="rd-foot"><i id="rprog"></i></div>
    <div class="rd-top" id="rtop" hidden>
      <button class="back" id="rback" type="button"><i></i>書架</button>
      <b class="rd-title">${esc(b.title)}</b>
    </div>
    <div class="rd-panel" id="rpanel" hidden>
      <div class="rd-row" id="ropts"></div>
      <div class="rd-row rd-jump"><input class="range" type="range" id="rjump" min="1" max="1" value="1" aria-label="跳到第幾頁"><span id="rjl" class="mono"></span></div>
    </div>
    <div class="rd-toc" id="rtoc" hidden></div>
  </div>`;
  const $ = (id) => el.querySelector(`#${id}`);
  const panel = $('rpanel');
  const top = $('rtop');
  const ctl = {
    $,
    shown: false,
    toggle(force) {
      this.shown = force ?? !this.shown;
      panel.hidden = top.hidden = !this.shown;
      if (this.shown) sfx.select();
    },
  };
  $('rback').onclick = () => { sfx.back(); go('books'); };
  return ctl;
}

// 手勢：點左／中／右三區，或左右滑。回呼 tap(where) where＝'L'|'C'|'R'，swipe(dir) dir＝-1 往左滑、1 往右滑
function gestures(area, { tap, swipe }) {
  let sx = 0, sy = 0, t0 = 0, id = null;
  const down = (e) => { if (id !== null) return; id = e.pointerId; sx = e.clientX; sy = e.clientY; t0 = Date.now(); };
  const up = (e) => {
    if (e.pointerId !== id) return;
    id = null;
    const dx = e.clientX - sx, dy = e.clientY - sy, dt = Date.now() - t0;
    if (Math.abs(dx) > 40 && Math.abs(dx) > Math.abs(dy) * 1.3 && dt < 800) { swipe(dx < 0 ? -1 : 1); return; }
    if (Math.abs(dx) < 12 && Math.abs(dy) < 12 && dt < 500) {
      const r = area.getBoundingClientRect();
      const x = (e.clientX - r.left) / r.width;
      tap(x < 0.3 ? 'L' : x > 0.7 ? 'R' : 'C');
    }
  };
  const cancel = () => { id = null; };
  area.addEventListener('pointerdown', down);
  area.addEventListener('pointerup', up);
  area.addEventListener('pointercancel', cancel);
  return () => { area.removeEventListener('pointerdown', down); area.removeEventListener('pointerup', up); area.removeEventListener('pointercancel', cancel); };
}

// ---------------------------------------------------------------- 文字書
async function textReader(el, b) {
  const res = await vault.api(`/api/books/text/${b.id}`, { raw: true, timeout: 60000 });
  if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error || '拿不到這本書的文字');
  const text = await res.text();
  const ctl = frame(el, b, 'text');
  const { $ } = ctl;
  const body = $('rbody');

  // 一段一行 → <p>；記每段在全文的位置（第幾個字）
  const paras = [];
  let pos = 0;
  for (const raw of text.split('\n')) {
    const start = pos;
    pos += raw.length + 1;
    let s = raw.replace(/^[ \t]+/, '');
    let off = start + (raw.length - s.length);
    let st = '';
    if (s.startsWith('# ')) { st = 'h'; s = s.slice(2); off += 2; }
    else if (s.startsWith('【圖說】')) { st = 'c'; s = s.slice(4); off += 4; }
    const lead = s.match(/^\u3000+/); // 原文自己的全形縮排去掉（排版會自己縮）
    if (lead) { s = s.slice(lead[0].length); off += lead[0].length; }
    s = s.replace(/\s+$/, '');
    if (s) paras.push({ o: off, s, st });
  }
  const LEN = text.length;
  // 整排欄用捲動（不是 transform）移到那一頁：瀏覽器只畫看得到的那頁，翻頁才快
  body.innerHTML = `<div class="rd-anim" id="ranim"><div class="rd-scroll" id="rscroll"><div class="rd-flow" id="rflow">${paras.map((p, i) =>
    `<p${p.st ? ` class="${p.st}"` : ''} data-i="${i}">${esc(p.s)}</p>`).join('')}</div></div></div>`;
  const flow = $('rflow');
  const anim = $('ranim');
  const scroller = $('rscroll');
  const nodes = [...flow.children];

  let size = Math.min(2, Math.max(0, +(localStorage.getItem(SIZE_STORE) ?? 1)));
  let step = 0, pages = 1, page = 0, heads = [];
  const saved = progress.get('book', b.id);
  let anchor = saved && saved.len === LEN ? saved.off : 0; // 目前這頁第一個字

  const colOf = (rect, base) => Math.round((rect.left - base) / step);
  function charCol(i, ci, base) {
    const t = nodes[i].firstChild;
    if (!t) return colOf(nodes[i].getBoundingClientRect(), base);
    const r = document.createRange();
    const c = Math.max(0, Math.min(ci, t.length - 1));
    r.setStart(t, c);
    r.setEnd(t, c + 1);
    const rect = r.getClientRects()[0] || r.getBoundingClientRect();
    return colOf(rect, base);
  }
  function paraAt(off) { // 最後一個開頭 <= off 的段
    let lo = 0, hi = paras.length - 1, best = 0;
    while (lo <= hi) { const m = (lo + hi) >> 1; if (paras[m].o <= off) { best = m; lo = m + 1; } else hi = m - 1; }
    return best;
  }
  function pageOf(off) {
    if (!paras.length) return 0;
    const base = flow.getBoundingClientRect().left;
    const i = paraAt(off);
    return Math.min(pages - 1, Math.max(0, charCol(i, off - paras[i].o, base)));
  }
  function offOf(pg) { // 這頁第一個字在全文的位置
    if (!paras.length) return 0;
    const base = flow.getBoundingClientRect().left;
    let lo = 0, hi = paras.length - 1, best = 0;
    while (lo <= hi) { const m = (lo + hi) >> 1; if (charCol(m, 0, base) <= pg) { best = m; lo = m + 1; } else hi = m - 1; }
    if (charCol(best, 0, base) === pg) return paras[best].o;
    const n = paras[best].s.length; // 這段從前一頁接過來：找這頁的第一個字
    let a = 0, z = n - 1, hit = n;
    while (a <= z) { const m = (a + z) >> 1; if (charCol(best, m, base) >= pg) { hit = m; z = m - 1; } else a = m + 1; }
    return hit < n ? paras[best].o + hit : (paras[best + 1]?.o ?? paras[best].o);
  }

  function layout() {
    const fs = SIZES[size];
    const W0 = body.clientWidth, H0 = body.clientHeight;
    const cols = Math.max(8, Math.floor((W0 - 40) / fs));
    const W = cols * fs;
    step = W0;
    flow.style.cssText = `--fs:${fs}px;width:${W}px;height:${H0 - 8}px;left:${(W0 - W) / 2}px;column-width:${W}px;column-gap:${W0 - W}px`;
    scroller.scrollLeft = 0;
    const base = flow.getBoundingClientRect().left;
    const last = nodes[nodes.length - 1];
    const lr = last ? [...last.getClientRects()].pop() : null;
    pages = lr ? colOf(lr, base) + 1 : 1;
    heads = nodes.filter((n) => n.classList.contains('h')).map((n) => ({ col: charCol(+n.dataset.i, 0, base), text: n.textContent, off: paras[+n.dataset.i].o }));
    $('rjump').max = pages;
  }
  function chapterOf(pg) {
    let t = '';
    for (const h of heads) { if (h.col <= pg) t = h.text; else break; }
    return t || b.title;
  }
  function paint() {
    scroller.scrollLeft = page * step;
    $('rch').textContent = chapterOf(page);
    $('rpg').textContent = `${page + 1}／${pages}`;
    $('rprog').style.width = `${((page + 1) / pages) * 100}%`;
    $('rjump').value = page + 1;
    $('rjump').style.setProperty('--p', `${pages > 1 ? (page / (pages - 1)) * 100 : 100}%`);
    $('rjl').textContent = `${page + 1}／${pages}`;
  }
  let busy = false;
  async function turn(to, dir) {
    if (to < 0) { toast('已經是第一頁'); return; }
    if (to >= pages) { toast('已經讀完了'); progress.set('book', b.id, { off: anchor, len: LEN, done: 1 }); return; }
    if (busy) return;
    busy = true;
    sfx.move();
    if (dir) await anim.animate([{ transform: 'translateX(0)', opacity: 1 }, { transform: `translateX(${-dir * 28}px)`, opacity: 0 }], { duration: 90, easing: 'ease-in', fill: 'forwards' }).finished;
    page = to;
    anchor = offOf(page);
    paint();
    if (dir) await anim.animate([{ transform: `translateX(${dir * 28}px)`, opacity: 0 }, { transform: 'translateX(0)', opacity: 1 }], { duration: 150, easing: 'ease-out', fill: 'forwards' }).finished;
    busy = false;
    progress.set('book', b.id, { off: anchor, len: LEN, done: page === pages - 1 ? 1 : 0 });
  }
  function relayout() {
    layout();
    page = pageOf(anchor);
    paint();
  }

  // 控制列：書架、目錄、字級
  $('ropts').innerHTML = `<button class="btn small" id="rtocb" type="button">目錄</button>
    <div class="rd-seg" role="group" aria-label="字級">${SIZE_NAMES.map((n, k) => `<button class="chip" data-s="${k}" type="button">${n}</button>`).join('')}</div>`;
  const segs = [...el.querySelectorAll('.rd-seg .chip')];
  const markSize = () => segs.forEach((s) => s.classList.toggle('on', +s.dataset.s === size));
  markSize();
  segs.forEach((s) => { s.onclick = () => { size = +s.dataset.s; localStorage.setItem(SIZE_STORE, size); markSize(); sfx.select(); relayout(); }; });
  $('rjump').oninput = () => { $('rjl').textContent = `${$('rjump').value}／${pages}`; };
  $('rjump').onchange = () => { page = +$('rjump').value - 1; anchor = offOf(page); paint(); progress.set('book', b.id, { off: anchor, len: LEN }); };
  const toc = $('rtoc');
  $('rtocb').onclick = () => {
    sfx.select();
    toc.innerHTML = `<div class="rd-toc-h"><b>目錄</b><button class="btn small" id="rtocx" type="button">關閉</button></div>
      <div class="rd-toc-list">${heads.length ? heads.map((h, k) => `<button type="button" data-k="${k}" class="${h.col <= page && (heads[k + 1]?.col ?? Infinity) > page ? 'on' : ''}"><span>${esc(h.text)}</span><i class="mono">${h.col + 1}</i></button>`).join('') : '<div class="empty">這本書沒有章節標題</div>'}</div>`;
    toc.hidden = false;
    toc.querySelector('.on')?.scrollIntoView({ block: 'center' });
    toc.querySelector('#rtocx').onclick = () => { toc.hidden = true; };
    toc.querySelectorAll('[data-k]').forEach((x) => { x.onclick = () => { toc.hidden = true; ctl.toggle(false); turn(heads[+x.dataset.k].col, 1); }; });
  };

  const offG = gestures(body, {
    tap: (w) => { if (ctl.shown && w !== 'C') { ctl.toggle(false); return; } if (w === 'C') ctl.toggle(); else turn(page + (w === 'R' ? 1 : -1), w === 'R' ? 1 : -1); },
    swipe: (d) => turn(page - d, -d),
  });
  const onKey = (e) => {
    if (e.target.closest('input')) return;
    if (e.key === 'ArrowRight' || e.key === 'PageDown' || e.key === ' ') { e.preventDefault(); turn(page + 1, 1); }
    else if (e.key === 'ArrowLeft' || e.key === 'PageUp') { e.preventDefault(); turn(page - 1, -1); }
    else if (e.key === 'Escape') { if (!toc.hidden) toc.hidden = true; else { sfx.back(); go('books'); } e.stopImmediatePropagation(); }
  };
  document.addEventListener('keydown', onKey, true);
  let rt;
  const onResize = () => { clearTimeout(rt); rt = setTimeout(relayout, 150); };
  window.addEventListener('resize', onResize);
  await (document.fonts?.ready || Promise.resolve());
  relayout();
  // 測試用：自我檢查看得到
  window.__reader = { kind: 'text', get page() { return page; }, get pages() { return pages; }, get anchor() { return anchor; }, turn: (d) => turn(page + d, d), setSize: (k) => segs[k].click() };
  return () => {
    offG();
    document.removeEventListener('keydown', onKey, true);
    window.removeEventListener('resize', onResize);
    progress.set('book', b.id, { off: anchor, len: LEN, done: page === pages - 1 ? 1 : 0 }, true);
    delete window.__reader;
  };
}

// ---------------------------------------------------------------- 圖頁書
function pageReader(el, b) {
  const ctl = frame(el, b, 'pages');
  const { $ } = ctl;
  const body = $('rbody');
  body.innerHTML = '<div class="rd-stage" id="rstage"></div><div class="rd-wait" id="rwait" hidden>讀取中…</div>';
  const stage = $('rstage');
  const rtl = !!b.rtl;
  const N = b.pages;
  const saved = progress.get('book', b.id);
  let leaf = saved ? saved.leaf : (b.famiDone ? 0 : b.famiLeaf || 0);
  leaf = Math.max(0, Math.min(N - 1, leaf || 0));
  let mode = localStorage.getItem(MODE_STORE) === 'half' ? 'half' : 'fit';
  let img = null, geo = null, part = 0, busy = false, headT;
  const url = (n) => vault.media(`/m/page/${b.id}/${n}`);
  const cache = new Map();
  function preload(n) {
    if (n < 0 || n >= N || cache.has(n)) return;
    const im = new Image();
    im.decoding = 'async';
    im.src = url(n);
    cache.set(n, im);
    if (cache.size > 8) cache.delete(cache.keys().next().value);
  }
  // 幾何：整頁＝contain；半頁＝cover，多出來的那一邊分段看
  function geometry(im) {
    const W = stage.clientWidth, H = stage.clientHeight;
    const nw = im.naturalWidth || 1, nh = im.naturalHeight || 1;
    const fit = Math.min(W / nw, H / nh);
    let s = fit, n = 1, axis = '';
    if (mode === 'half') {
      const cover = Math.max(W / nw, H / nh);
      if (cover / fit > 1.12) {
        s = cover;
        axis = nw * s - W > 1 ? 'x' : 'y';
        const view = axis === 'x' ? W : H, full = axis === 'x' ? nw * s : nh * s;
        n = Math.max(2, Math.ceil(full / (view * 0.92)));
      }
    }
    return { W, H, w: nw * s, h: nh * s, n, axis };
  }
  function place(im, g, k, animate) {
    let x = (g.W - g.w) / 2, y = (g.H - g.h) / 2;
    if (g.axis === 'x') { const over = g.w - g.W; const t = g.n > 1 ? k / (g.n - 1) : 0; x = rtl ? -over * (1 - t) : -over * t; }
    if (g.axis === 'y') { const over = g.h - g.H; y = -over * (g.n > 1 ? k / (g.n - 1) : 0); }
    im.style.width = `${g.w}px`;
    im.style.height = `${g.h}px`;
    im.style.transition = animate ? 'transform 220ms ease-out' : 'none';
    im.style.transform = `translate(${x}px, ${y}px)`;
  }
  function head() {
    $('rch').textContent = b.title;
    $('rpg').textContent = `${leaf + 1}／${N}`;
    $('rprog').style.width = `${((leaf + 1) / N) * 100}%`;
    $('rjump').value = leaf + 1;
    $('rjump').style.setProperty('--p', `${N > 1 ? (leaf / (N - 1)) * 100 : 100}%`);
    $('rjl').textContent = `${leaf + 1}／${N}`;
    // 頁碼翻頁後顯示 1.6 秒
    el.querySelector('.rd-head').classList.add('show');
    clearTimeout(headT);
    headT = setTimeout(() => el.querySelector('.rd-head')?.classList.remove('show'), 1600);
  }
  async function show(n, dir = 0, atEnd = false) {
    if (n < 0) { toast('已經是第一頁'); return; }
    if (n >= N) { toast('已經是最後一頁'); progress.set('book', b.id, { leaf: N - 1, pages: N, done: 1 }); return; }
    if (busy) return;
    busy = true;
    const im = cache.get(n) || new Image();
    if (!cache.has(n)) { im.src = url(n); cache.set(n, im); }
    const wt = setTimeout(() => { $('rwait').hidden = false; }, 300);
    try {
      if (!im.complete || !im.naturalWidth) await new Promise((ok, bad) => { im.onload = ok; im.onerror = () => bad(new Error('這一頁拿不到')); });
      await im.decode?.().catch(() => {});
    } catch (e) {
      clearTimeout(wt); $('rwait').hidden = true; busy = false;
      cache.delete(n);
      toast(vault.online === false ? '家裡離線，書頁拿不到' : e.message, true);
      vault.ensureTicket(3 * 3600e3).catch(() => {});
      return;
    }
    clearTimeout(wt);
    $('rwait').hidden = true;
    const next = im.cloneNode();
    next.className = 'rd-img';
    next.alt = `第 ${n + 1} 頁`;
    next.draggable = false;
    geo = geometry(im);
    part = atEnd ? geo.n - 1 : 0;
    place(next, geo, part, false);
    stage.appendChild(next);
    const old = img;
    img = next;
    leaf = n;
    head();
    if (dir && old) {
      // 新頁從翻的方向滑進來：右翻書的下一頁從左邊進來
      const from = (rtl ? -1 : 1) * dir * stage.clientWidth * 0.35;
      sfx.move();
      next.animate([{ translate: `${from}px 0`, opacity: 0.2 }, { translate: '0 0', opacity: 1 }], { duration: 160, easing: 'ease-out' });
      old.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 160, fill: 'forwards' });
      await wait(165);
    }
    old?.remove();
    busy = false;
    progress.set('book', b.id, { leaf, pages: N, done: leaf === N - 1 ? 1 : 0 });
    for (const k of [n + 1, n + 2, n - 1]) preload(k);
  }
  function next() { if (geo && part < geo.n - 1) { part++; place(img, geo, part, true); sfx.move(); } else show(leaf + 1, 1); }
  function prev() { if (geo && part > 0) { part--; place(img, geo, part, true); sfx.move(); } else show(leaf - 1, -1, true); }

  $('ropts').innerHTML = `<div class="rd-seg" role="group" aria-label="顯示方式"><button class="chip" data-m="fit" type="button">整頁</button><button class="chip" data-m="half" type="button">半頁</button></div>
    <span class="rd-note">${rtl ? '右翻書：點左邊下一頁' : '點右邊下一頁'}</span>`;
  const segs = [...el.querySelectorAll('.rd-seg .chip')];
  const markMode = () => segs.forEach((s) => s.classList.toggle('on', s.dataset.m === mode));
  markMode();
  segs.forEach((s) => { s.onclick = () => { mode = s.dataset.m; localStorage.setItem(MODE_STORE, mode); markMode(); sfx.select(); if (img) { geo = geometry(img); part = 0; place(img, geo, 0, false); } }; });
  $('rjump').max = N;
  $('rjump').oninput = () => { $('rjl').textContent = `${$('rjump').value}／${N}`; };
  $('rjump').onchange = () => show(+$('rjump').value - 1);

  const fwd = rtl ? 'L' : 'R';
  const offG = gestures(body, {
    tap: (w) => { if (ctl.shown && w !== 'C') { ctl.toggle(false); return; } if (w === 'C') ctl.toggle(); else if (w === fwd) next(); else prev(); },
    swipe: (d) => { if ((rtl && d > 0) || (!rtl && d < 0)) next(); else prev(); },
  });
  const onKey = (e) => {
    if (e.target.closest('input')) return;
    const nextKey = rtl ? 'ArrowLeft' : 'ArrowRight';
    const prevKey = rtl ? 'ArrowRight' : 'ArrowLeft';
    if (e.key === nextKey || e.key === ' ' || e.key === 'PageDown') { e.preventDefault(); next(); }
    else if (e.key === prevKey || e.key === 'PageUp') { e.preventDefault(); prev(); }
    else if (e.key === 'Escape') { sfx.back(); go('books'); e.stopImmediatePropagation(); }
  };
  document.addEventListener('keydown', onKey, true);
  let rt;
  const onResize = () => { clearTimeout(rt); rt = setTimeout(() => { if (img) { geo = geometry(img); part = Math.min(part, geo.n - 1); place(img, geo, part, false); } }, 150); };
  window.addEventListener('resize', onResize);
  show(leaf);
  window.__reader = { kind: 'pages', get page() { return leaf; }, get pages() { return N; }, get part() { return part; }, get parts() { return geo?.n || 1; }, next, prev, setMode: (m) => segs.find((s) => s.dataset.m === m)?.click() };
  return () => {
    offG();
    clearTimeout(headT);
    document.removeEventListener('keydown', onKey, true);
    window.removeEventListener('resize', onResize);
    progress.set('book', b.id, { leaf, pages: N, done: leaf === N - 1 ? 1 : 0 }, true);
    delete window.__reader;
  };
}
