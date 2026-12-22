// GBA：唱片式封面牆（排法在 coverflow.js）。上次玩的排第一，往右是更早玩的，頭尾相接。
// 點中間那張或「開始」就進遊戲（play.html）；音樂自動暫停，不問。
import { sfx } from './sfx.js?v=2612230031';
import { $, esc, wait } from './ui.js?v=2612230031';
import { vault } from './vault.js?v=2612230031';
import { player } from './player.js?v=2612230031';
import { library } from './library.js?v=2612230031';
import { covers } from './covers.js?v=2612230031';
import { saves } from './saves.js?v=2612230031';
import { coverflow } from './coverflow.js?v=2612230031';
import { particles } from './particles.js?v=2612230031';
import { warm } from './warm.js?v=2612230031';
import { ICON } from './icons.js?v=2612230031';

const RECENT = 'mypocket.recentGames';
const FIND_AT = 30; // 超過這麼多款才需要搜尋
const ui = { q: '', id: '' };

export function recentIds() { try { return JSON.parse(localStorage.getItem(RECENT) || '[]'); } catch { return []; } }
export function pushRecent(id) {
  const r = recentIds().filter((x) => x !== id);
  r.unshift(id);
  localStorage.setItem(RECENT, JSON.stringify(r.slice(0, 20)));
}
export function whenText(ms) {
  const d = new Date(ms), now = new Date(), day = (x) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
  const n = Math.round((day(now) - day(d)) / 86400e3), hm = `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
  return n === 0 ? `今天 ${hm}` : n === 1 ? `昨天 ${hm}` : `${d.getMonth() + 1}/${d.getDate()} ${hm}`;
}

export function playUrl(id) {
  // 鑰匙若在網址上就跟著帶過去（主畫面網頁 App 的儲存和 Safari 分開）
  const h = new URLSearchParams(location.hash.slice(1));
  const p = new URLSearchParams({ id });
  if (h.get('k')) p.set('k', h.get('k'));
  return `play.html#${p}`;
}

export function mount(el) {
  el.innerHTML = `<div class="g-wrap"><div class="g-head" id="gh" hidden><input class="search" id="gq" type="search" placeholder="找遊戲" autocomplete="off" enterkeyhint="search"></div>
    <div class="g-strip" id="gs"></div><div class="g-info" id="gi"></div>
    <div class="w-acts" id="ga"><button class="btn primary go" id="ggo" type="button">${ICON.play}<span>開始</span></button></div>
    <div class="cf-pos" id="gp"></div></div><div class="whiteout" id="gwo"></div>`;
  const q = (id) => el.querySelector(`#${id}`);
  const info = q('gi'), qi = q('gq');
  qi.value = ui.q;
  let list = [], flow = null, going = false, wasPlaying = false, waiting = new Map();

  function ordered() {
    const all = library.games?.games || [], ids = recentIds();
    const rank = new Map(ids.map((id, i) => [id, i]));
    const s = ui.q.trim().toLowerCase();
    return all.map((g, i) => [g, rank.get(g.id) ?? 1e6, g.saveTime || 0, i]).filter(([g]) => !s || g.name.toLowerCase().includes(s))
      .sort((a, b) => a[1] - b[1] || b[2] - a[2] || a[3] - b[3]).map((x) => x[0]);
  }
  function render() {
    flow?.destroy();
    flow = null;
    const all = library.games?.games;
    q('ga').hidden = !all;
    q('gh').hidden = !all || all.length <= FIND_AT;
    if (!all) {
      info.innerHTML = `<div class="empty">${library.error.games ? `${esc(library.error.games)}<br>` : ''}${vault.key ? '正在向家裡拿遊戲清單…' : '還沒有入口鑰匙，請到「設定」貼上'}</div>`;
      return;
    }
    list = ordered();
    q('ga').hidden = !list.length;
    if (!list.length) { info.innerHTML = '<div class="empty">找不到這款遊戲</div>'; return; }
    flow = coverflow(q('gs'), {
      count: list.length, start: Math.max(0, list.findIndex((g) => g.id === ui.id)), aspect: 1.56, fill: 0.8, max: 300, cy: 0.5, pos: q('gp'),
      html: (i) => (list[i].coverId ? `<img ${covers.at(list[i].coverId, 512)} alt="" draggable="false">` : `<span class="ph">${esc(list[i].name)}</span>`),
      onChange: paintInfo, onOpen: launch, onMove: (d) => particles.flow(d),
    });
    paintInfo(flow.sel);
    particles.relayout();
  }
  function paintInfo(i) {
    const g = list[i];
    if (!g) return;
    ui.id = g.id;
    const left = vault.online === false && waiting.has(g.id); // 平常傳得很快，連不到家裡才需要說
    info.innerHTML = `<h2>${esc(g.name)}</h2><p>${left ? '存檔還在這台，連上家裡就會傳' : g.saveTime ? `上次玩 ${whenText(g.saveTime)}` : ''}</p>`;
  }

  async function launch() {
    const g = list[flow?.sel];
    if (!g || going) return;
    going = true;
    sfx.launch();
    wasPlaying = player.playing;
    if (wasPlaying) { player.wantPlay = false; player.audio.pause(); }
    player.save();
    pushRecent(g.id);
    sessionStorage.setItem('mypocket.wall', '1'); // 遊戲離開時退回這一頁，不用重新載入
    const card = flow.card()?.querySelector('.g-cv'), r = card?.getBoundingClientRect(), v = $('sky').getBoundingClientRect();
    card?.animate([{ transform: 'none', filter: 'none' }, { transform: 'scale(1.7)', filter: 'brightness(1.9)' }], { duration: 360, easing: 'cubic-bezier(.55,0,.8,.4)', fill: 'forwards' });
    if (r) particles.burst(r.left - v.left + r.width / 2, r.top - v.top + r.height / 2, { n: 70, power: 330, up: 0.15, size: 3, life: 0.9 });
    q('gwo').classList.add('on');
    await wait(370);
    warm.stop();
    location.href = playUrl(g.id);
  }
  // 清單更新：順序和封面都沒變就只換文字，不重排
  const same = (a, b) => a.length === b.length && a.every((g, i) => g.id === b[i].id && g.name === b[i].name && g.coverId === b[i].coverId);
  async function refresh() {
    const next = ordered();
    if (flow && same(list, next)) list = next; else render();
    waiting = await saves.waiting();
    if (flow) paintInfo(flow.sel);
  }
  // 從遊戲回來，瀏覽器會把這一頁原樣還回來：白光退掉、剛玩的排第一、存檔時間重拿；進遊戲前在播的音樂接著播（手機不准就維持暫停）
  const awake = (e) => {
    if (!e.persisted) return;
    going = false;
    const w = q('gwo'), fresh = w.cloneNode(); // 換一塊新的：退回來時瀏覽器可能把動畫清掉、卻把白光留在最後一格
    fresh.className = 'whiteout';
    w.replaceWith(fresh);
    render();
    library.load('games');
    warm.start();
    if (wasPlaying) { wasPlaying = false; player.audio.play().then(() => { player.wantPlay = true; }).catch(() => {}); }
  };
  window.addEventListener('pageshow', awake);

  q('ggo').onclick = launch;
  let qt;
  qi.addEventListener('input', () => { clearTimeout(qt); qt = setTimeout(() => { ui.q = qi.value; render(); }, 160); });
  const onKey = (e) => {
    if (e.target.closest('input') || !flow) return;
    const k = { ArrowLeft: -1, ArrowRight: 1 }[e.key];
    if (k) { e.preventDefault(); flow.step(k); } else if (e.key === 'Enter') { e.preventDefault(); launch(); }
  };
  document.addEventListener('keydown', onKey);
  const off = library.on((k) => { if (k === 'games') refresh(); });
  render();
  library.load('games');
  const wt = setTimeout(warm.start, 500); // 先讓清單和封面走
  document.addEventListener('visibilitychange', warm.start);
  particles.scene('floor', floorAt(() => flow, q('gs'), info));
  return () => { off(); clearTimeout(qt); clearTimeout(wt); document.removeEventListener('visibilitychange', warm.start); flow?.destroy(); document.removeEventListener('keydown', onKey); window.removeEventListener('pageshow', awake); };
}

// 封面牆腳下的流動地板：地平線在封面腰部，往下鋪到畫面底（書架也用這個）
export function floorAt(flow, strip, info) {
  return (W, H) => {
    const s = strip.getBoundingClientRect(), v = $('sky').getBoundingClientRect(), n = info.getBoundingClientRect();
    const y = (flow()?.ground ?? s.top + s.height * 0.88) - v.top + 18;
    return { x: W / 2, y, r: W * 0.62, phi: 0.3, gain: 0.95, tint: 0.15, quiet: [24, n.top - v.top - 2, W - 24, n.bottom - v.top + 4] };
  };
}
