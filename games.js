// GBA 封面牆：唱片式（照掌機 scr_wall.c，排法在 coverflow.js），左右拖曳翻；點中間那張或「開始」走啟動儀式，進 play.html。
import { sfx } from './sfx.js?v=2612170140';
import { esc, ask, wait, toast } from './ui.js?v=2612170140';
import { vault } from './vault.js?v=2612170140';
import { player } from './player.js?v=2612170140';
import { library } from './library.js?v=2612170140';
import { coverflow } from './coverflow.js?v=2612170140';

const RECENT = 'mypocket.recentGames';
const FILTERS = [['all', '全部'], ['tw', '繁中'], ['save', '有存檔'], ['recent', '最近玩']];
const ui = { filter: 'all', q: '', id: '' };

export function recentIds() { try { return JSON.parse(localStorage.getItem(RECENT) || '[]'); } catch { return []; } }
export function pushRecent(id) {
  const r = recentIds().filter((x) => x !== id);
  r.unshift(id);
  localStorage.setItem(RECENT, JSON.stringify(r.slice(0, 20)));
}
const fmtDate = (ms) => { const d = new Date(ms); return `${d.getMonth() + 1}/${d.getDate()} ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`; };

export function playUrl(id) {
  // 鑰匙若在網址上就跟著帶過去（主畫面網頁 App 的儲存和 Safari 分開）
  const h = new URLSearchParams(location.hash.slice(1));
  const p = new URLSearchParams({ id });
  if (h.get('k')) p.set('k', h.get('k'));
  return `play.html#${p}`;
}

export function mount(el) {
  el.innerHTML = `<div class="g-wrap">
    <div class="g-head">
      <div class="chips" id="gf">${FILTERS.map(([k, n]) => `<button class="chip" data-f="${k}" type="button">${n}</button>`).join('')}</div>
      <input class="search" id="gq" type="search" placeholder="找遊戲名稱" autocomplete="off" enterkeyhint="search">
    </div>
    <div class="g-strip" id="gs"></div>
    <div class="g-info" id="gi"></div>
    <div class="cf-pos" id="gp"></div>
  </div><div class="whiteout" id="gwo"></div>`;
  const strip = el.querySelector('#gs');
  const info = el.querySelector('#gi');
  const pos = el.querySelector('#gp');
  const qi = el.querySelector('#gq');
  qi.value = ui.q;
  let list = [];
  let flow = null;

  function filtered() {
    const all = library.games?.games || [];
    const q = ui.q.trim().toLowerCase();
    let r = all;
    if (ui.filter === 'tw') r = r.filter((g) => g.tag === '繁中');
    else if (ui.filter === 'save') r = r.filter((g) => g.saveTime).sort((a, b) => b.saveTime - a.saveTime);
    else if (ui.filter === 'recent') { const ids = recentIds(); r = ids.map((id) => all.find((g) => g.id === id)).filter(Boolean); }
    if (q) r = r.filter((g) => g.name.toLowerCase().includes(q));
    return r;
  }
  function render() {
    el.querySelectorAll('.chip').forEach((c) => c.classList.toggle('on', c.dataset.f === ui.filter));
    flow?.destroy();
    flow = null;
    pos.innerHTML = '';
    if (!library.games) {
      info.innerHTML = `<div class="empty">${library.error.games ? `${esc(library.error.games)}<br>` : ''}${vault.key ? '正在向家裡拿遊戲清單…' : '還沒有入口鑰匙，請到「設定」貼上。'}</div>`;
      return;
    }
    list = filtered();
    if (!list.length) {
      info.innerHTML = `<div class="empty">${ui.filter === 'recent' ? '還沒有玩過的遊戲' : ui.filter === 'save' ? '還沒有存檔' : '找不到符合的遊戲'}</div>`;
      return;
    }
    flow = coverflow(strip, {
      count: list.length,
      start: Math.max(0, list.findIndex((g) => g.id === ui.id)),
      aspect: 0.9,
      html: (i) => (list[i].coverId
        ? `<img src="${esc(vault.cover(list[i].coverId, 320))}" alt="" draggable="false">`
        : `<span class="ph">${esc(list[i].name)}<small>GBA</small></span>`),
      pos,
      onChange: paintInfo,
      onOpen: launch,
    });
    paintInfo(flow.sel);
  }
  function paintInfo(i) {
    const g = list[i];
    if (!g) return;
    ui.id = g.id;
    info.innerHTML = `<h2>${esc(g.name)}</h2>
      <p>${g.tag ? `<span class="tag">${esc(g.tag)}</span>` : ''}<span>${(g.size / 1048576).toFixed(1)} MB</span>
      <span>${g.saveTime ? `家裡存檔 ${fmtDate(g.saveTime)}` : '還沒有存檔'}</span></p>
      <button class="btn primary g-go" id="ggo" type="button">開始遊戲</button>`;
    info.querySelector('#ggo').onclick = launch;
  }

  async function launch() {
    const g = list[flow?.sel];
    if (!g) return;
    if (player.playing) {
      const ok = await ask('進遊戲會停止音樂', '遊戲在另一頁開，音樂會先暫停。玩完回來可以從播放中接著聽。', [
        { label: '暫停音樂，開始遊戲', primary: true, value: true }, { label: '取消', value: false }]);
      if (!ok) return;
    }
    sfx.launch();
    player.wantPlay = false;
    player.audio.pause();
    player.save();
    pushRecent(g.id);
    flow.card()?.animate([{ transform: 'scale(1)' }, { transform: 'scale(1.5)', filter: 'brightness(1.8)' }], { duration: 380, easing: 'cubic-bezier(.55,0,.8,.4)', fill: 'forwards' });
    el.querySelector('#gwo').animate([{ opacity: 0 }, { opacity: 0.95 }], { duration: 380, easing: 'ease-in', fill: 'forwards' });
    await wait(400);
    location.href = playUrl(g.id);
  }

  el.querySelectorAll('.chip').forEach((c) => { c.onclick = () => { sfx.select(); ui.filter = c.dataset.f; render(); }; });
  let qt;
  qi.addEventListener('input', () => { clearTimeout(qt); qt = setTimeout(() => { ui.q = qi.value; render(); }, 200); });
  const onKey = (e) => {
    if (e.target.closest('input') || !flow) return;
    const k = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -10, ArrowDown: 10 }[e.key];
    if (k) { e.preventDefault(); flow.go(flow.sel + k); }
    else if (e.key === 'Enter') { e.preventDefault(); launch(); }
    else if (e.key === 'PageUp' || e.key === 'PageDown') { // L／R：換分類
      e.preventDefault();
      const cs = [...el.querySelectorAll('.chip')];
      const i = cs.findIndex((c) => c.dataset.f === ui.filter);
      const c = cs[(i + (e.key === 'PageDown' ? 1 : -1) + cs.length) % cs.length];
      c.click();
      el.querySelector('.chip.on')?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    }
  };
  document.addEventListener('keydown', onKey);
  const off = library.on((k) => { if (k === 'games') render(); });
  render();
  library.load('games');
  if (!vault.key) toast('還沒有入口鑰匙', true);
  return () => { off(); flow?.destroy(); document.removeEventListener('keydown', onKey); };
}
