// 電子書書架：唱片式（同 GBA 封面帶）——中間那本朝前，兩邊斜著疊、地上有倒影。
// 照掌機的書架（F:\RG35XXSP\cairn\books.md）：書名、種類標籤（文字／漫畫／圖文／攻略）、讀到哪＋短進度條、位置「04 / 08」。
// 點中間那本或「閱讀」進閱讀器（#v=read&b=<id>）；進來時停在最後讀的那本。
import { sfx } from './sfx.js?v=2612161659';
import { esc, toast, hashParams } from './ui.js?v=2612161659';
import { vault } from './vault.js?v=2612161659';
import { library } from './library.js?v=2612161659';
import { progress } from './progress.js?v=2612161659';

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
    <div class="g-strip b-strip" id="bs"></div>
    <div class="g-info" id="bi"></div>
  </div>`;
  const strip = el.querySelector('#bs');
  const info = el.querySelector('#bi');
  const qi = el.querySelector('#bq');
  qi.value = ui.q;
  let list = [];
  let on = -1;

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
    if (b.coverId && vault.ticketNow()) return `<img src="${esc(vault.cover(b.coverId, 360))}" alt="" loading="lazy">${bar}`;
    return `<span class="ph">${esc(b.title)}<small>${esc(b.tag)}</small></span>${bar}`;
  }
  function render() {
    el.querySelectorAll('.chip').forEach((c) => c.classList.toggle('on', c.dataset.f === ui.filter));
    if (!library.books) {
      strip.innerHTML = '';
      info.innerHTML = `<div class="empty">${library.error.books ? `${esc(library.error.books)}<br>` : ''}${vault.key ? '正在向家裡拿書單…' : '還沒有入口鑰匙，請到「設定」貼上。'}</div>`;
      return;
    }
    list = filtered();
    if (!list.length) {
      strip.innerHTML = '';
      info.innerHTML = `<div class="empty">${ui.filter === 'reading' ? '沒有讀到一半的書' : '找不到符合的書'}</div>`;
      return;
    }
    strip.innerHTML = list.map((b, i) => `<button class="g-card" data-i="${i}" type="button" aria-label="${esc(b.title)}"><span class="g-cv${b.type === 'text' ? ' txt' : ''}">${cover(b)}</span></button>`).join('');
    const start = Math.max(0, list.findIndex((b) => b.id === ui.id));
    on = -1;
    requestAnimationFrame(() => { center(start, false); mark(start); });
  }
  function center(i, smooth = true) {
    const c = strip.children[i];
    if (c) strip.scrollTo({ left: c.offsetLeft - (strip.clientWidth - c.offsetWidth) / 2, behavior: smooth ? 'smooth' : 'auto' });
  }
  function mark(i) {
    if (i === on || !list[i]) return;
    if (on >= 0) sfx.move();
    on = i;
    ui.id = list[i].id;
    [...strip.children].forEach((c, k) => {
      c.classList.toggle('on', k === i);
      c.classList.toggle('l', k < i);
      c.classList.toggle('r', k > i);
    });
    const b = list[i];
    const pct = bookPct(b);
    const size = b.type === 'text' ? `約 ${Math.round(b.chars / 1000)} 千字` : `共 ${b.pages} 頁`;
    info.innerHTML = `<h2>${esc(b.title)}</h2>
      <p><span class="tag">${esc(b.tag)}</span>${b.series && b.series !== b.title ? `<span>${esc(b.series)}</span>` : ''}<span>${size}</span></p>
      <div class="b-read"><span>${readState(b)}</span><i><b style="width:${Math.round(pct * 100)}%"></b></i>
        <span class="g-count">${String(i + 1).padStart(2, '0')} / ${String(list.length).padStart(2, '0')}</span></div>
      <button class="btn primary g-go" id="bgo" type="button">${pct > 0 && pct < 0.995 ? '繼續閱讀' : '閱讀'}</button>`;
    info.querySelector('#bgo').onclick = open;
  }
  let st;
  strip.addEventListener('scroll', () => {
    clearTimeout(st);
    st = setTimeout(() => {
      const mid = strip.scrollLeft + strip.clientWidth / 2;
      let best = 0, bd = Infinity;
      [...strip.children].forEach((c, k) => { const d = Math.abs(c.offsetLeft + c.offsetWidth / 2 - mid); if (d < bd) { bd = d; best = k; } });
      mark(best);
    }, 60);
  }, { passive: true });
  strip.addEventListener('click', (e) => {
    const c = e.target.closest('.g-card');
    if (!c) return;
    const i = +c.dataset.i;
    if (i === on) open(); else { center(i); mark(i); }
  });

  function open() {
    const b = list[on];
    if (!b) return;
    if (!vault.online && vault.online !== null) { toast('家裡離線，書頁拿不到', true); return; }
    sfx.select();
    localStorage.setItem('mypocket.lastBook', b.id);
    const card = strip.children[on];
    card.animate([{ transform: 'scale(1)' }, { transform: 'scale(1.25)', opacity: 0.2 }], { duration: 220, easing: 'ease-in', fill: 'forwards' });
    setTimeout(() => { location.hash = readUrl(b.id).slice(1); }, 200);
  }

  el.querySelectorAll('.chip').forEach((c) => { c.onclick = () => { sfx.select(); ui.filter = c.dataset.f; render(); }; });
  let qt;
  qi.addEventListener('input', () => { clearTimeout(qt); qt = setTimeout(() => { ui.q = qi.value; render(); }, 200); });
  const onKey = (e) => {
    if (e.target.closest('input')) return;
    if (e.key === 'ArrowLeft' && on > 0) { e.preventDefault(); center(on - 1); mark(on - 1); }
    else if (e.key === 'ArrowRight' && on < list.length - 1) { e.preventDefault(); center(on + 1); mark(on + 1); }
    else if (e.key === 'Enter') { e.preventDefault(); open(); }
  };
  document.addEventListener('keydown', onKey);
  const off = library.on((k) => { if (k === 'books') render(); });
  const offP = progress.on(() => render());
  render();
  library.load('books');
  progress.load();
  vault.ensureTicket().then(() => { if (!strip.querySelector('img') && list.some((b) => b.coverId)) render(); }).catch(() => {});
  if (!vault.key) toast('還沒有入口鑰匙', true);
  return () => { off(); offP(); document.removeEventListener('keydown', onKey); };
}
