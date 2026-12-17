// 電子書書架：唱片式（照掌機 scr_books.c，同 GBA 封面牆，排法在 coverflow.js）——中間那本朝前，兩邊斜 64° 疊著、越遠越暗、地上有倒影。
// 下方照掌機：書名、種類標籤＋「讀到 6／18 頁」＋短進度條、位置條「05 / 08」；L R 換系列在手機上是「上一套／下一套」。
// 點中間那本或「閱讀」進閱讀器（#v=read&b=<id>）；進來時停在最後讀的那本。
import { sfx } from './sfx.js?v=2612171446';
import { esc, toast, hashParams } from './ui.js?v=2612171446';
import { vault } from './vault.js?v=2612171446';
import { library } from './library.js?v=2612171446';
import { progress } from './progress.js?v=2612171446';
import { coverflow } from './coverflow.js?v=2612171446';

const FILTERS = [['all', '全部'], ['reading', '讀到一半'], ['text', '文字'], ['comic', '漫畫'], ['other', '圖文・攻略']];
const ui = { filter: 'all', q: '', id: localStorage.getItem('mypocket.lastBook') || '' };

// 讀到幾 %：自己的進度優先，沒有就用 FamiBook 館主讀到的那頁
export function bookPct(b) {
  const p = progress.get('book', b.id);
  if (b.type === 'text') return p && p.len ? Math.min(1, p.off / p.len) : 0;
  const leaf = p ? p.leaf : b.famiLeaf;
  if (!b.pages) return 0;
  if (p ? p.done : b.famiDone) return 1;
  return leaf > 0 ? Math.min(1, (leaf + 1) / b.pages) : 0;
}
export function readState(b) {
  const pct = bookPct(b);
  if (pct >= 0.995) return '讀完了';
  if (pct <= 0) return '還沒讀';
  return `讀到 ${Math.max(1, Math.round(pct * 100))}%`;
}

// 掌機的說法：「讀到 78／197 頁」「讀完了　共 197 頁」「還沒讀　共 197 頁」；文字書用百分比
function progText(b) {
  const pct = bookPct(b);
  if (b.type === 'text') {
    const size = `約 ${Math.round(b.chars / 1000)} 千字`;
    if (pct >= 0.995) return `讀完了　${size}`;
    if (pct <= 0) return `還沒讀　${size}`;
    return pct < 0.01 ? '剛開始讀' : `讀到 ${Math.round(pct * 100)}%`;
  }
  const p = progress.get('book', b.id);
  const leaf = p ? p.leaf : b.famiLeaf;
  if (pct >= 0.995) return `讀完了　共 ${b.pages} 頁`;
  if (leaf > 0) return `讀到 ${leaf + 1}／${b.pages} 頁`;
  return `還沒讀　共 ${b.pages} 頁`;
}

export function readUrl(id) {
  const h = hashParams();
  h.set('v', 'read');
  h.set('b', id);
  return `#${h}`;
}

export function mount(el) {
  el.innerHTML = `<div class="g-wrap b-wrap">
    <div class="g-head">
      <div class="chips" id="bf">${FILTERS.map(([k, n]) => `<button class="chip" data-f="${k}" type="button">${n}</button>`).join('')}</div>
      <input class="search" id="bq" type="search" placeholder="找書名或系列" autocomplete="off" enterkeyhint="search">
    </div>
    <div class="g-strip" id="bs"></div>
    <div class="g-info" id="bi"></div>
    <div class="cf-pos" id="bp"></div>
  </div>`;
  const strip = el.querySelector('#bs');
  const info = el.querySelector('#bi');
  const pos = el.querySelector('#bp');
  const qi = el.querySelector('#bq');
  qi.value = ui.q;
  let list = [];
  let flow = null;

  function filtered() {
    const all = library.books?.books || [];
    const q = ui.q.trim().toLowerCase();
    let r = all;
    if (ui.filter === 'reading') {
      r = all.filter((b) => { const p = bookPct(b); return p > 0 && p < 0.995; })
        .sort((a, b) => (progress.get('book', b.id)?.at || 0) - (progress.get('book', a.id)?.at || 0));
    } else if (ui.filter === 'text') r = r.filter((b) => b.type === 'text');
    else if (ui.filter === 'comic') r = r.filter((b) => b.tag === '漫畫');
    else if (ui.filter === 'other') r = r.filter((b) => b.tag === '圖文' || b.tag === '攻略');
    if (q) r = r.filter((b) => b.title.toLowerCase().includes(q) || (b.series || '').toLowerCase().includes(q));
    return r;
  }
  function cover(b) {
    const pct = bookPct(b);
    const bar = pct > 0 ? `<i class="b-bar" style="width:${Math.round(pct * 100)}%"></i>` : '';
    if (b.coverId && vault.ticketNow()) return `<img src="${esc(vault.cover(b.coverId, 360))}" alt="" draggable="false">${bar}`;
    return `<span class="ph">${esc(b.title)}<small>${esc(b.tag)}</small></span>${bar}`;
  }
  const setKey = (b) => b.series || `#${b.id}`;
  // 換系列（掌機的 L R）：下一套＝往後第一本不同系列的；上一套＝這套的第一本，已經在第一本就到上一套的第一本
  function seriesJump(dir) {
    const i = flow.sel;
    const k = setKey(list[i]);
    let j = i;
    if (dir > 0) { while (j < list.length && setKey(list[j]) === k) j++; if (j >= list.length) return; }
    else {
      while (j > 0 && setKey(list[j - 1]) === k) j--;
      if (j === i) { if (j === 0) return; const pk = setKey(list[j - 1]); j--; while (j > 0 && setKey(list[j - 1]) === pk) j--; }
    }
    flow.go(j);
  }
  function render() {
    el.querySelectorAll('.chip').forEach((c) => c.classList.toggle('on', c.dataset.f === ui.filter));
    flow?.destroy();
    flow = null;
    pos.innerHTML = '';
    if (!library.books) {
      info.innerHTML = `<div class="empty">${library.error.books ? `${esc(library.error.books)}<br>` : ''}${vault.key ? '正在向家裡拿書單…' : '還沒有入口鑰匙，請到「設定」貼上。'}</div>`;
      return;
    }
    list = filtered();
    if (!list.length) {
      info.innerHTML = `<div class="empty">${ui.filter === 'reading' ? '沒有讀到一半的書' : '找不到符合的書'}</div>`;
      return;
    }
    const multiSet = new Set(list.map(setKey)).size > 1;
    flow = coverflow(strip, {
      count: list.length,
      start: Math.max(0, list.findIndex((b) => b.id === ui.id)),
      aspect: 0.68,
      html: (i) => cover(list[i]),
      cls: (i) => (list[i].type === 'text' ? 'txt' : ''),
      pos,
      onChange: paintInfo,
      onOpen: open,
    });
    paintInfo(flow.sel, multiSet);
  }
  function paintInfo(i, multiSet = new Set(list.map(setKey)).size > 1) {
    const b = list[i];
    if (!b) return;
    ui.id = b.id;
    const pct = bookPct(b);
    const started = pct > 0 && pct < 0.995;
    info.innerHTML = `<h2>${esc(b.title)}</h2>
      <p class="b-meta"><span class="tag">${esc(b.tag)}</span><span>${progText(b)}</span>${started ? `<i class="b-mini"><b style="width:${Math.round(pct * 100)}%"></b></i>` : ''}</p>
      <div class="b-acts">${multiSet ? '<button class="btn b-set" data-d="-1" type="button" aria-label="上一套">‹ 上一套</button>' : ''}
        <button class="btn primary g-go" id="bgo" type="button">${started ? '繼續讀' : '閱讀'}</button>
        ${multiSet ? '<button class="btn b-set" data-d="1" type="button" aria-label="下一套">下一套 ›</button>' : ''}</div>`;
    info.querySelector('#bgo').onclick = open;
    info.querySelectorAll('.b-set').forEach((x) => { x.onclick = () => seriesJump(+x.dataset.d); });
  }

  function open() {
    const b = list[flow?.sel];
    if (!b) return;
    if (!vault.online && vault.online !== null) { toast('家裡離線，書頁拿不到', true); return; }
    sfx.select();
    localStorage.setItem('mypocket.lastBook', b.id);
    flow.card()?.animate([{ filter: 'brightness(1)' }, { filter: 'brightness(1.6)', opacity: 0.2 }], { duration: 220, easing: 'ease-in', fill: 'forwards' });
    setTimeout(() => { location.hash = readUrl(b.id).slice(1); }, 200);
  }

  el.querySelectorAll('.chip').forEach((c) => { c.onclick = () => { sfx.select(); ui.filter = c.dataset.f; render(); }; });
  let qt;
  qi.addEventListener('input', () => { clearTimeout(qt); qt = setTimeout(() => { ui.q = qi.value; render(); }, 200); });
  const onKey = (e) => {
    if (e.target.closest('input') || !flow) return;
    const k = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -10, ArrowDown: 10 }[e.key];
    if (k) { e.preventDefault(); flow.go(flow.sel + k); }
    else if (e.key === 'q' || e.key === 'e') { e.preventDefault(); seriesJump(e.key === 'e' ? 1 : -1); }
    else if (e.key === 'Enter') { e.preventDefault(); open(); }
    else if (e.key === 'PageUp' || e.key === 'PageDown') { e.preventDefault(); seriesJump(e.key === 'PageDown' ? 1 : -1); } // 掌機的 L／R：換系列
  };
  document.addEventListener('keydown', onKey);
  const off = library.on((k) => { if (k === 'books') render(); });
  const offP = progress.on(() => { if (flow) paintInfo(flow.sel); });
  render();
  library.load('books');
  progress.load();
  vault.ensureTicket().then(() => { if (flow && !strip.querySelector('img') && list.some((b) => b.coverId)) render(); }).catch(() => {});
  if (!vault.key) toast('還沒有入口鑰匙', true);
  return () => { off(); offP(); flow?.destroy(); document.removeEventListener('keydown', onKey); };
}
