// 電子書書架：唱片式（同 GBA 封面牆，排法在 coverflow.js）——中間那本朝前，兩邊斜 64° 疊著、越遠越暗、地上有倒影。
// 分類和搜尋在最下面一列。點中間那本就從上次讀到的地方打開；進來時停在最後讀的那本。
import { sfx } from './sfx.js?v=2612222115';
import { esc, toast, go } from './ui.js?v=2612222115';
import { vault } from './vault.js?v=2612222115';
import { library } from './library.js?v=2612222115';
import { progress } from './progress.js?v=2612222115';
import { covers } from './covers.js?v=2612222115';
import { coverflow } from './coverflow.js?v=2612222115';
import { particles } from './particles.js?v=2612222115';
import { floorAt } from './games.js?v=2612222115';
import { ICON } from './icons.js?v=2612222115';

const FILTERS = [['all', '全部'], ['reading', '在讀'], ['text', '文字'], ['comic', '漫畫'], ['other', '圖文']];
const ui = { filter: 'all', q: '', find: false, id: localStorage.getItem('mypocket.lastBook') || '' };

// 讀到幾 %：自己的進度優先，沒有就用 FamiBook 館主讀到的那頁
export function bookPct(b) {
  const p = progress.get('book', b.id);
  if (b.type === 'text') return p && p.len ? Math.min(1, p.off / p.len) : 0;
  const leaf = p ? p.leaf : b.famiLeaf;
  if (!b.pages) return 0;
  if (p ? p.done : b.famiDone) return 1;
  return leaf > 0 ? Math.min(1, (leaf + 1) / b.pages) : 0;
}
function progText(b) {
  const pct = bookPct(b);
  if (pct >= 0.995) return '讀完了';
  if (pct <= 0) return '還沒讀';
  return pct < 0.01 ? '剛開始讀' : `讀到 ${Math.round(pct * 100)}%`;
}

export function mount(el, { slot }) {
  slot.innerHTML = FILTERS.map(([k, n]) => `<button class="tab txt" data-f="${k}" type="button">${n}</button>`).join('') + `<button class="tab only" data-find type="button" aria-label="搜尋">${ICON.search}</button>`;
  el.innerHTML = `<div class="g-wrap"><div class="g-head" id="bh"><input class="search" id="bq" type="search" placeholder="書名、系列" autocomplete="off" enterkeyhint="search"></div>
    <div class="g-strip" id="bs"></div><div class="g-info" id="bi"></div>
    <div class="w-acts" id="ba"><button class="btn sq" id="bl" type="button" aria-label="上一套">${ICON.prev}</button><button class="btn primary go" id="bgo" type="button"></button><button class="btn sq" id="br" type="button" aria-label="下一套">${ICON.next}</button></div>
    <div class="cf-pos" id="bp"></div></div>`;
  const q = (id) => el.querySelector(`#${id}`);
  const strip = q('bs'), info = q('bi'), qi = q('bq');
  qi.value = ui.q;
  let list = [], flow = null, sets = false;

  function filtered() {
    const all = library.books?.books || [];
    const s = ui.find ? ui.q.trim().toLowerCase() : '';
    let r = all;
    if (ui.filter === 'reading') {
      r = all.filter((b) => { const p = bookPct(b); return p > 0 && p < 0.995; })
        .sort((a, b) => (progress.get('book', b.id)?.at || 0) - (progress.get('book', a.id)?.at || 0));
    } else if (ui.filter === 'text') r = r.filter((b) => b.type === 'text');
    else if (ui.filter === 'comic') r = r.filter((b) => b.tag === '漫畫');
    else if (ui.filter === 'other') r = r.filter((b) => b.tag === '圖文' || b.tag === '攻略');
    return s ? r.filter((b) => b.title.toLowerCase().includes(s) || (b.series || '').toLowerCase().includes(s)) : r;
  }
  function cover(b) {
    const pct = bookPct(b), bar = pct > 0 ? `<i class="b-bar" style="width:${Math.round(pct * 100)}%"></i>` : '';
    return (b.coverId ? `<img ${covers.at(b.coverId, 512)} alt="" draggable="false">` : `<span class="ph">${esc(b.title)}<small>${esc(b.tag)}</small></span>`) + bar;
  }
  const setKey = (b) => b.series || `#${b.id}`;
  // 換一套：往後＝下一套的第一本；往前＝這套的第一本，已經在第一本就到上一套的第一本
  function seriesJump(dir) {
    const i = flow.sel, k = setKey(list[i]), n = list.length;
    let j = i;
    if (dir > 0) { while (j < n && setKey(list[j]) === k) j++; if (j >= n) j = 0; } else {
      while (j > 0 && setKey(list[j - 1]) === k) j--;
      if (j === i) { j = (i - 1 + n) % n; const pk = setKey(list[j]); while (j > 0 && setKey(list[j - 1]) === pk) j--; }
    }
    sfx.move();
    flow.go(j, { user: true });
  }
  function render() {
    slot.querySelectorAll('[data-f]').forEach((c) => c.classList.toggle('on', c.dataset.f === ui.filter));
    slot.querySelector('[data-find]').classList.toggle('on', ui.find);
    q('bh').hidden = !ui.find;
    flow?.destroy();
    flow = null;
    q('ba').hidden = true;
    if (!library.books) {
      info.innerHTML = `<div class="empty">${library.error.books ? `${esc(library.error.books)}<br>` : ''}${vault.key ? '正在向家裡拿書單…' : '還沒有入口鑰匙，請到「設定」貼上'}</div>`;
      return;
    }
    list = filtered();
    if (!list.length) { info.innerHTML = `<div class="empty">${ui.filter === 'reading' && !ui.q ? '沒有讀到一半的書' : '找不到這本書'}</div>`; return; }
    sets = new Set(list.map(setKey)).size > 1 && list.some((b, i) => i && b.series && b.series === list[i - 1].series);
    q('ba').hidden = false;
    for (const id of ['bl', 'br']) q(id).classList.toggle('off', !sets);
    flow = coverflow(strip, {
      count: list.length, start: Math.max(0, list.findIndex((b) => b.id === ui.id)), aspect: 0.68, fill: 0.84, max: 330, cy: 0.49, pos: q('bp'),
      html: (i) => cover(list[i]), cls: (i) => (list[i].type === 'text' ? 'txt' : ''),
      onChange: paintInfo, onOpen: open, onMove: (d) => particles.flow(d),
    });
    paintInfo(flow.sel);
    particles.relayout();
  }
  function paintInfo(i) {
    const b = list[i];
    if (!b) return;
    ui.id = b.id;
    const pct = bookPct(b), started = pct > 0 && pct < 0.995;
    info.innerHTML = `<h2>${esc(b.title)}</h2><p><span>${progText(b)}</span>${started ? `<i class="b-mini"><b style="width:${Math.round(pct * 100)}%"></b></i>` : ''}</p>`;
    q('bgo').textContent = started ? '繼續讀' : '閱讀';
  }
  function open() {
    const b = list[flow?.sel];
    if (!b) return;
    if (vault.online === false) { toast('家裡離線，書頁拿不到', true); return; }
    sfx.select();
    localStorage.setItem('mypocket.lastBook', b.id);
    go('read', { b: b.id }, { from: flow.card()?.getBoundingClientRect() });
  }

  q('bgo').onclick = open;
  q('bl').onclick = () => seriesJump(-1);
  q('br').onclick = () => seriesJump(1);
  slot.onclick = (e) => {
    const f = e.target.closest('[data-f]'), s = e.target.closest('[data-find]');
    if (f) { sfx.move(); ui.filter = f.dataset.f; render(); }
    if (s) { sfx.move(); ui.find = !ui.find; if (!ui.find) { ui.q = ''; qi.value = ''; } render(); if (ui.find) qi.focus(); }
  };
  let qt;
  qi.addEventListener('input', () => { clearTimeout(qt); qt = setTimeout(() => { ui.q = qi.value; render(); }, 160); });
  qi.addEventListener('keydown', (e) => { if (e.key === 'Enter') qi.blur(); });
  const onKey = (e) => {
    if (e.target.closest('input') || !flow) return;
    const k = { ArrowLeft: -1, ArrowRight: 1 }[e.key];
    if (k) { e.preventDefault(); flow.step(k); }
    else if (e.key === 'PageUp' || e.key === 'PageDown') { e.preventDefault(); seriesJump(e.key === 'PageDown' ? 1 : -1); }
    else if (e.key === 'Enter') { e.preventDefault(); open(); }
  };
  document.addEventListener('keydown', onKey);
  const off = library.on((k) => { if (k === 'books') render(); });
  const offP = progress.on(() => { if (flow) paintInfo(flow.sel); });
  render();
  library.load('books');
  progress.load();
  particles.scene('floor', floorAt(() => flow, strip, info));
  return () => { off(); offP(); clearTimeout(qt); flow?.destroy(); document.removeEventListener('keydown', onKey); };
}
