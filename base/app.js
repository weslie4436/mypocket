// 基地的外殼：居家（立體平面圖、場景、裝置）和雷達。操作卡、提示、音效用口袋那一套（../ui.js、../sfx.js）。
import { $, esc, toast, sheet, ask } from '../ui.js?v=2612230009';
import { sfx } from '../sfx.js?v=2612230009';
import { KINDS, VACUUM_STATUS, LAUNDRY_STATE } from './home-model.js?v=2612230009';
import { ICONS } from './icons.js?v=2612230009';
import { setupNav } from './nav.js?v=2612230009';
import { createMockHome } from './mock-home.js?v=2612230009';
import { createVaultHome } from './vault-home.js?v=2612230009';
import { createRadar, formatDist, ago } from './radar.js?v=2612230009';

const enc = (v) => esc(JSON.stringify(v));

// 入口鑰匙：網址的 ?k= 或 #k= 優先，記在這台裝置。網址不清掉，加入主畫面時才帶得走。
const KEY_STORE = 'smarthome.key';
function readKey() {
  const fromUrl = new URLSearchParams(location.search).get('k') || new URLSearchParams(location.hash.slice(1)).get('k');
  if (fromUrl) localStorage.setItem(KEY_STORE, fromUrl);
  return fromUrl || localStorage.getItem(KEY_STORE) || '';
}
const homeKey = readKey();
let origin = (window.VAULT_ORIGIN || '').replace(/\/$/, '');
// 有鑰匙就連家裡；沒有才顯示示範資料
// 沒拿到隧道網址就用一個打不通的：空的會變成打給 github.io 自己，鑰匙不能送去那裡
const source = homeKey ? createVaultHome(origin || 'https://no-tunnel.invalid', homeKey) : createMockHome();
const POLL_MS = 45000;

// 隧道重開後網址會換，瀏覽器可能還留著舊的 config.js：連不到時跳過暫存重拿一次，真的換了就用新的
async function newOrigin() {
  const js = await fetch('https://weslie4436.github.io/smarthome/config.js', { cache: 'reload' }).then((r) => r.text()).catch(() => '');
  const o = js.match(/https:\/\/[\w.-]+/)?.[0];
  if (!o || o === origin) return false;
  origin = o;
  Object.assign(source, createVaultHome(o, homeKey));
  return true;
}

const ui = {
  home: null,
  room: 'all',
  sheetId: null,
  pending: new Map(), // 步進器：先顯示新數值，停手後再送
};

// ---------- 小工具 ----------
const device = (id) => ui.home.devices.find((d) => d.id === id);
const kindOf = (d) => KINDS[d.kind];
const isRunning = (d) => d.online && kindOf(d).running(d.state);
const isAlert = (d) => d.online && !!(kindOf(d).alert && kindOf(d).alert(d.state));

// 平常不出現；連不到、鑰匙不對、沒有鑰匙才在最上面說一句
function tell(msg) {
  $('link').hidden = !msg;
  $('link').textContent = msg;
}

// 重畫時保住焦點（手把操作時焦點不能跳走）
function keepFocus(fn) {
  const a = document.activeElement;
  const key = a && a.dataset ? a.dataset.navId : null;
  const hadPadRing = a && a.classList && a.classList.contains('nav-focus');
  fn();
  if (!key) return;
  const el = document.querySelector(`[data-nav-id="${CSS.escape(key)}"]`);
  if (el) {
    el.focus({ preventScroll: true });
    if (hadPadRing) el.classList.add('nav-focus');
  }
}

// ---------- 畫面 ----------
function renderScenes() {
  $('scenes').innerHTML = ui.home.scenes.map((s) => `
    <button class="pick scene" data-nav data-nav-id="scene-${esc(s.id)}" data-act="scene" data-id="${esc(s.id)}">
      <span class="scene-text"><b>${esc(s.name)}</b><span>${esc(s.detail)}</span></span>
    </button>`).join('');
}

function roomDots(roomId) {
  const devs = ui.home.devices.filter((d) => roomId === 'all' || d.room === roomId);
  return devs.map((d) => {
    const cls = !d.online ? 'offline' : isAlert(d) ? 'alert' : isRunning(d) ? 'on' : '';
    return `<i class="dot ${cls}"></i>`;
  }).join('');
}

// 一塊地板某一邊沒被同一間房的其他塊貼住的區段，就是要立牆的地方。
// 回傳 [起, 迄]，以這一邊的長度為 1。
function openSpans(p, others, side) {
  const [x, y, w, h] = p;
  const horiz = side === 'n' || side === 's';
  const len = horiz ? w : h;
  const start = horiz ? x : y;
  let spans = [[0, len]];
  for (const [qx, qy, qw, qh] of others) {
    const touch = side === 'n' ? qy + qh === y : side === 's' ? qy === y + h : side === 'w' ? qx + qw === x : qx === x + w;
    if (!touch) continue;
    const a = (horiz ? qx : qy) - start;
    const b = a + (horiz ? qw : qh);
    spans = spans.flatMap(([s, e]) => [[s, Math.min(e, a)], [Math.max(s, b), e]]).filter(([s, e]) => e - s > 0.01);
  }
  return spans.map(([s, e]) => [s / len, e / len]);
}

function walls(p, others) {
  if (!p) return '<i class="wall n"></i><i class="wall s"></i><i class="wall w"></i><i class="wall e"></i>';
  return ['n', 's', 'w', 'e'].map((side) => openSpans(p, others, side).map(([s, e]) => {
    const pos = side === 'n' || side === 's' ? `left:${s * 100}%;width:${(e - s) * 100}%` : `top:${s * 100}%;height:${(e - s) * 100}%`;
    return `<i class="wall ${side}" style="${pos}"></i>`;
  }).join('')).join('');
}

function renderPlan() {
  const plan = ui.home.plan;
  const mapped = !!(plan && plan.cols && plan.rows);
  const el = $('plan');
  el.classList.toggle('is-mapped', mapped);
  el.style.setProperty('--cols', mapped ? plan.cols : 3);
  if (mapped) el.style.setProperty('--rows', plan.rows); else el.style.removeProperty('--rows');
  const hasDevices = (id) => ui.home.devices.some((d) => d.room === id);
  // 有格局時，沒有位置的房間不畫在圖上（裝置清單照常列）
  const rooms = mapped ? ui.home.rooms.filter((r) => Array.isArray(r.rect) && r.rect.length) : ui.home.rooms;
  el.innerHTML = rooms.map((r) => {
    const c = r.climate;
    // 沒有裝置也沒有感測器的房間（浴室、更衣室）只是格局：不能選、標籤只寫名字
    const active = !mapped || hasDevices(r.id) || !!c || !!r.climateNote;
    const climate = c
      ? `<span class="room-climate"><span class="room-temp">${Number(c.temp).toFixed(1)}<small>°</small></span><span class="room-hum">${esc(c.humidity)}%</span></span>`
      : active ? `<span class="room-note">${esc(r.climateNote || '沒有感測器')}</span>` : '';
    const pieces = mapped ? r.rect : [null];
    return pieces.map((p, i) => {
      const place = p ? `style="grid-column:${p[0] + 1} / span ${p[2]};grid-row:${p[1] + 1} / span ${p[3]}"` : '';
      // 按鈕只當地板（瀏覽器會把按鈕內的 3D 壓平），牆與標籤放在外層的 3D 容器
      const floor = i === 0 && active
        ? `<button class="room-floor" data-nav data-nav-point data-nav-id="room-${esc(r.id)}" data-act="room" data-id="${esc(r.id)}" aria-pressed="${ui.room === r.id}" aria-label="${esc(r.name)}"></button>`
        : `<div class="room-floor" ${active ? `data-act="room" data-id="${esc(r.id)}"` : ''}></div>`;
      const tag = i === 0 ? `
        <i class="room-stem"></i>
        <span class="room-tag">
          <span class="room-name">${esc(r.name)}</span>
          ${climate}
          ${active ? `<span class="room-dots">${roomDots(r.id)}</span>` : ''}
        </span>` : '';
      return `
      <div class="room ${r.size === 'wide' && !mapped ? 'wide' : ''} ${ui.room === r.id ? 'is-on' : ''} ${active ? '' : 'is-passive'}" ${place}>
        ${floor}
        ${walls(p, pieces.filter((q) => q !== p))}
        ${tag}
      </div>`;
    }).join('');
  }).join('');
  fitPlan();
}

// 轉到哪個角度，整張平面圖都留在畫面裡、放在正中間（傾斜 57°、視距 1100px 和 app.css 一樣）
function fitPlan() {
  const el = $('plan'), w = el.offsetWidth, h = el.offsetHeight;
  const rooms = [...el.querySelectorAll('.room')];
  if (!w || !rooms.length) return;
  const a = turn * Math.PI / 180, tilt = Math.sin(57 * Math.PI / 180);
  const xs = rooms.flatMap((r) => [[0, 0], [1, 0], [0, 1], [1, 1]].map(([i, j]) => {
    const x = r.offsetLeft + r.offsetWidth * i - w / 2, y = r.offsetTop + r.offsetHeight * j - h / 2;
    return (x * Math.cos(a) - y * Math.sin(a)) * 1100 / (1100 - (x * Math.sin(a) + y * Math.cos(a)) * tilt);
  }));
  const lo = Math.min(...xs), hi = Math.max(...xs);
  const fit = Math.min(1, el.parentElement.clientWidth / (hi - lo));
  el.style.setProperty('--fit', fit);
  el.style.setProperty('--shift', `${-fit * (lo + hi) / 2}px`);
}
addEventListener('resize', fitPlan);

function renderDevices() {
  const list = ui.home.devices.filter((d) => ui.room === 'all' || d.room === ui.room);
  const room = ui.home.rooms.find((r) => r.id === ui.room);
  const running = list.filter(isRunning).length;
  $('devices-title').textContent = room ? room.name : '全部裝置';
  $('running').textContent = running ? `${running} 台運轉中` : '';
  $('room-all').hidden = !room;
  if (!list.length) {
    $('devices').innerHTML = '<p class="devices-empty">這個房間還沒有裝置。</p>';
    return;
  }
  $('devices').innerHTML = list.map((d, i) => {
    const k = kindOf(d);
    const s = d.state;
    const sum = d.online ? k.summary(s) : '離線';
    const cls = [!d.online && 'is-offline', isRunning(d) && 'is-running', isAlert(d) && 'is-alert'].filter(Boolean).join(' ');
    const power = k.hasPower ? `
      <button class="switch dev-power" data-nav data-nav-id="power-${esc(d.id)}" data-act="power" data-id="${esc(d.id)}" role="switch" aria-checked="${!!s.power}" aria-label="${esc(d.name)}電源" ${d.online ? '' : 'disabled'}><i></i></button>` : '';
    return `
      <article class="dev ${cls}" data-dev="${esc(d.id)}">
        <button class="pick" data-nav ${i === 0 ? 'data-nav-start' : ''} data-nav-id="open-${esc(d.id)}" data-act="open" data-id="${esc(d.id)}">
          <span class="dev-icon">${ICONS[k.icon]}</span>
          <span class="dev-text"><span class="dev-name">${esc(d.name)}</span><span class="dev-sum">${esc(sum)}</span></span>
        </button>
        ${power}
      </article>`;
  }).join('');
}

function meter(value, max) {
  const on = Math.round((Number(value) / max) * 10);
  return `<span class="meter ${on <= 2 ? 'low' : ''}">${Array.from({ length: 10 }, (_, i) => `<i class="${i < on ? 'on' : ''}"></i>`).join('')}</span>`;
}

function renderControl(d, c) {
  const k = kindOf(d);
  const s = d.state;
  if (c.showIf && !c.showIf(s)) return '';
  const off = (c.needsPower && k.hasPower && !s.power) || !d.online;
  const dis = off ? 'disabled' : '';
  const label = c.label ? `<span class="ctl-label">${esc(c.label)}</span>` : '';
  const nid = (x) => `ctl-${d.id}-${c.key || c.type}-${x}`;

  if (c.type === 'segment') {
    return `<div class="ctl">${label}<div class="seg" role="group" aria-label="${esc(c.label)}">${c.options.map(([v, t]) => `
      <button data-nav data-nav-id="${esc(nid(v))}" data-act="set" data-key="${esc(c.key)}" data-value="${enc(v)}" aria-pressed="${s[c.key] === v}" ${dis}>${esc(t)}</button>`).join('')}
    </div></div>`;
  }
  if (c.type === 'stepper') {
    const pend = ui.pending.get(`${d.id}.${c.key}`);
    const v = pend ? pend.value : s[c.key];
    return `<div class="ctl">${label}<div class="stepper">
      <button data-nav data-nav-id="${esc(nid('minus'))}" data-act="step" data-key="${esc(c.key)}" data-delta="${-c.step}" aria-label="降低${esc(c.label)}" ${dis || (v <= c.min ? 'disabled' : '')}>−</button>
      <output>${esc(v)}${esc(c.unit)}</output>
      <button data-nav data-nav-id="${esc(nid('plus'))}" data-act="step" data-key="${esc(c.key)}" data-delta="${c.step}" aria-label="提高${esc(c.label)}" ${dis || (v >= c.max ? 'disabled' : '')}>＋</button>
    </div></div>`;
  }
  if (c.type === 'toggle') {
    return `<div class="ctl"><button class="switch toggle" data-nav data-nav-id="${esc(nid('t'))}" data-act="set" data-key="${esc(c.key)}" data-value="${enc(!s[c.key])}" role="switch" aria-checked="${!!s[c.key]}" ${dis}>
      <span>${esc(c.label)}</span><i></i></button></div>`;
  }
  if (c.type === 'actions') {
    return `<div class="ctl">${label}<div class="actions">${c.items.map(([act, t, can], i) => `
      <button class="btn ${i === 0 ? 'primary' : ''}" data-nav data-nav-id="${esc(nid(act))}" data-act="action" data-action="${esc(act)}" ${!d.online || !can(s) ? 'disabled' : ''}>${esc(t)}</button>`).join('')}
    </div></div>`;
  }
  if (c.type === 'laundry') {
    return `<div class="ctl laundry">${['washer', 'dryer'].map((u) => {
      const x = s[u];
      const time = x.state === 'running' ? `<span class="unit-time">${x.remaining}<small> 分</small></span>` : '';
      const btn = x.state === 'running'
        ? `<button class="btn" data-nav data-nav-id="${esc(nid(u + '-stop'))}" data-act="action" data-action="laundryStop" data-unit="${u}">暫停</button>`
        : `<button class="btn primary" data-nav data-nav-id="${esc(nid(u + '-start'))}" data-act="action" data-action="laundryStart" data-unit="${u}" ${s.remoteStart ? '' : 'disabled'}>開始</button>`;
      return `<div class="unit"><span class="unit-name">${esc(x.name)}</span>
        <span class="unit-state">${esc(LAUNDRY_STATE[x.state] || x.state)}${x.course !== '—' ? ` ・ ${esc(x.course)}` : ''}</span>${time}${btn}</div>`;
    }).join('')}
    <p class="sheet-sub">遠端啟動：${s.remoteStart ? '已開啟' : '未開啟'}</p></div>`;
  }
  return '';
}

function renderSheet() {
  if (!card) return;
  if (ui.sheetId === ENV_SHEET) { renderEnvSheet(); return; }
  const d = device(ui.sheetId);
  if (!d) return;
  const k = kindOf(d);
  const s = d.state;
  const room = ui.home.rooms.find((r) => r.id === d.room);
  const readings = d.online && k.readings ? `<div class="readings">${k.readings(s).map((r) => `
    <div class="reading"><b>${esc(r.value)}<small>${esc(r.unit)}</small></b><span>${esc(r.label)}</span>${r.max ? meter(r.value, r.max) : ''}</div>`).join('')}</div>` : '';
  const power = k.hasPower ? `
    <div class="ctl"><button class="switch toggle" data-nav data-nav-id="sheet-power" data-act="power" data-id="${esc(d.id)}" role="switch" aria-checked="${!!s.power}" ${d.online ? '' : 'disabled'}>
      <span>電源</span><i></i></button></div>` : '';
  const status = !d.online ? '離線' : (k === KINDS.vacuum || k === KINDS.vacuumMop) ? (VACUUM_STATUS[s.status] || s.status) : k.summary(s);
  $('card').innerHTML = `
    <div class="sheet-head">
      <span class="dev-icon">${ICONS[k.icon]}</span>
      <div><h2 class="sheet-title">${esc(d.name)}</h2>
      <p class="sheet-sub">${esc(room ? room.name : '未分配')} ・ ${esc(status)}</p></div>
    </div>
    ${!d.online ? '<p class="note">這台目前離線。確認電源與網路後，狀態會自動更新。</p>' : ''}
    ${readings}${power}
    ${k.controls.map((c) => renderControl(d, c)).join('')}
    ${k.note ? `<p class="note">${esc(k.note)}</p>` : ''}`;
}

function renderAll() {
  keepFocus(() => {
    renderScenes();
    renderPlan();
    renderDevices();
    if (ui.sheetId) renderSheet();
  });
}

// ---------- 操作卡 ----------
// 面板本身（上緣往下拉、點背景、Esc 都能收）是 ../ui.js 的 sheet()；這裡只管裡面的內容
let returnFocusId = null;
let card = null;
function openSheet(id) {
  returnFocusId = document.activeElement && document.activeElement.dataset ? document.activeElement.dataset.navId : null;
  ui.sheetId = id;
  card = sheet('<div id="card"></div>');
  card.done.then(sheetClosed);
  renderSheet();
  document.documentElement.style.overflow = 'hidden';
  const padRing = !!document.querySelector('.nav-focus');
  const first = padRing && $('sheet').querySelector('[data-nav]:not(:disabled)');
  if (first) { first.focus({ preventScroll: true }); first.classList.add('nav-focus'); }
}
function closeSheet() {
  if (!card) return false;
  sfx.back();
  card.close();
  return true;
}
function sheetClosed() {
  card = null;
  flushPending();
  ui.sheetId = null;
  document.documentElement.style.overflow = '';
  const padRing = !!document.querySelector('.nav-focus');
  const back = returnFocusId && document.querySelector(`[data-nav-id="${CSS.escape(returnFocusId)}"]`);
  if (back) { back.focus({ preventScroll: true }); if (padRing) back.classList.add('nav-focus'); }
}

// ---------- 送指令 ----------
async function send(id, change, el) {
  const d = device(id);
  if (el) el.classList.add('is-busy');
  try {
    const updated = await source.send(id, change);
    Object.assign(d, updated);
    sfx.done();
  } catch (e) {
    toast(e.message || '指令沒有送達，請再試一次', true);
  }
  if (el) el.classList.remove('is-busy');
  renderAll();
}

function flushPending() {
  for (const [key, p] of ui.pending) {
    clearTimeout(p.timer);
    ui.pending.delete(key);
    const [id, field] = key.split('.');
    send(id, { [field]: p.value });
  }
}

function step(id, key, delta) {
  const d = device(id);
  const c = kindOf(d).controls.find((x) => x.key === key);
  const pkey = `${id}.${key}`;
  const cur = ui.pending.get(pkey);
  const base = cur ? cur.value : d.state[key];
  const value = Math.min(c.max, Math.max(c.min, base + delta));
  if (cur) clearTimeout(cur.timer);
  const timer = setTimeout(() => {
    ui.pending.delete(pkey);
    send(id, { [key]: value }, document.querySelector('.stepper'));
  }, 650);
  ui.pending.set(pkey, { value, timer });
  renderAll();
}

async function runScene(id, el) {
  const scene = ui.home.scenes.find((s) => s.id === id);
  el.classList.add('is-busy');
  try {
    const { home, failed } = await source.runScene(id);
    ui.home.devices = home.devices;
    if (failed.length) toast(`「${scene.name}」已執行，但${failed.join('、')}`, true);
    else { toast(`「${scene.name}」已執行`); sfx.done(); }
  } catch (e) {
    toast(e.message || '場景沒有執行成功', true);
  }
  el.classList.remove('is-busy');
  renderAll();
}

document.addEventListener('click', (e) => {
  const el = e.target.closest('[data-act]');
  if (!el || el.disabled || el.classList.contains('is-busy')) return;
  const act = el.dataset.act;
  const id = el.dataset.id || ui.sheetId;
  sfx.select();
  if (act === 'room') { ui.room = ui.room === el.dataset.id ? 'all' : el.dataset.id; renderAll(); return; } // 再點一次同一間＝看全家
  if (act === 'scene') { runScene(el.dataset.id, el); return; }
  if (act === 'open') { openSheet(id); return; }
  if (act === 'env') { openSheet(ENV_SHEET); return; }
  if (act === 'power') { send(id, { power: !device(id).state.power }, el); return; }
  if (act === 'set') { send(id, { [el.dataset.key]: JSON.parse(el.dataset.value) }, el); return; }
  if (act === 'step') { step(id, el.dataset.key, Number(el.dataset.delta)); return; }
  if (act === 'action') {
    const change = { action: el.dataset.action };
    if (el.dataset.unit) change.unit = el.dataset.unit;
    send(id, change, el);
  }
});

// ---------- 手把／鍵盤 ----------
function shoulder(dir) {
  if (ui.sheetId || !ui.home) return;
  const order = ['all', ...ui.home.rooms.map((r) => r.id)];
  const i = order.indexOf(ui.room);
  ui.room = order[(i + dir + order.length) % order.length];
  sfx.move();
  renderAll();
  const tile = document.querySelector(`[data-nav-id="room-${CSS.escape(ui.room)}"]`);
  if (tile && document.querySelector('.nav-focus')) { tile.focus({ preventScroll: true }); tile.classList.add('nav-focus'); }
}

// ---------- 轉動平面圖 ----------
// 角度存在這台裝置；拖曳、右搖桿、[ ] 鍵都只改 CSS 變數 --turn，房間與標籤跟著轉。
const TURN_STORE = 'smarthome.planTurn';
const DEFAULT_TURN = -38;
const savedTurn = localStorage.getItem(TURN_STORE);
let turn = savedTurn !== null && Number.isFinite(Number(savedTurn)) ? Number(savedTurn) : DEFAULT_TURN;
let saveTimer;

function setTurn(value, animate = false) {
  turn = value;
  $('plan').classList.toggle('is-turning', !animate);
  $('plan').style.setProperty('--turn', `${turn}deg`);
  fitPlan();
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    const norm = ((Math.round(turn) % 360) + 540) % 360 - 180;
    localStorage.setItem(TURN_STORE, String(norm));
  }, 400);
}
setTurn(turn, true);

const holoView = document.querySelector('.holo-view');
let drag = null;
let swallowClick = false;
holoView.addEventListener('pointerdown', (e) => {
  if (e.button !== 0) return;
  drag = { x: e.clientX, y: e.clientY, start: turn, id: e.pointerId, moved: false };
});
holoView.addEventListener('pointermove', (e) => {
  if (!drag || e.pointerId !== drag.id) return;
  const dx = e.clientX - drag.x;
  if (!drag.moved) {
    if (Math.abs(dx) < 8) return;
    // 上下滑比較多＝想捲頁面，不轉
    if (Math.abs(e.clientY - drag.y) > Math.abs(dx)) { drag = null; return; }
    drag.moved = true;
    holoView.setPointerCapture(e.pointerId);
    holoView.classList.add('is-dragging');
  }
  setTurn(drag.start + dx * 0.45);
});
function endDrag() {
  if (!drag) return;
  if (drag.moved) {
    swallowClick = true; // 拖完放手不要順便點到房間
    setTimeout(() => { swallowClick = false; }, 0);
    holoView.classList.remove('is-dragging');
  }
  drag = null;
}
holoView.addEventListener('pointerup', endDrag);
holoView.addEventListener('pointercancel', endDrag);
holoView.addEventListener('click', (e) => {
  if (swallowClick) { e.stopPropagation(); e.preventDefault(); swallowClick = false; }
}, true);
holoView.addEventListener('dblclick', (e) => {
  if (!e.target.closest('[data-act]')) setTurn(DEFAULT_TURN, true);
});
document.addEventListener('keydown', (e) => {
  if (ui.sheetId) return;
  if (ui.view === 'radar') {
    if (e.key === '[') radarZoom(-1);
    if (e.key === ']') radarZoom(1);
    return;
  }
  if (e.key === '[') setTurn(turn - 30, true);
  if (e.key === ']') setTurn(turn + 30, true);
});

// ---------- 雷達 ----------
const radar = createRadar({ view: $('radar-view'), plane: $('radar-plane'), canvas: $('radar-map'), tags: $('radar-tags'), source });
const TRACK_POLL_MS = source.live ? 10000 : 3000;
let track = null;
let trackTimer = null;
let trackLoading = false;
let lastSeen = {}; // 人 → 上次看到的回報時間，新位置進來響一聲

function radarZoom(d) {
  if (radar.zoomBy(d)) { sfx.move(); renderTarget(); }
}

function renderPeople() {
  const people = (track && track.people) || [];
  if (!people.length) {
    $('people').innerHTML = `<p class="devices-empty">${track ? '還沒收到任何人的位置。' : '讀取中…'}</p>`;
    return;
  }
  $('people').innerHTML = people.map((p, i) => `
    <button class="pick scene person ${p.id === radar.followId ? 'is-on' : ''}" data-nav ${i === 0 ? 'data-nav-start' : ''} data-nav-id="person-${esc(p.id)}" data-act="follow" data-id="${esc(p.id)}" aria-pressed="${p.id === radar.followId}">
      <span class="scene-text"><b>${esc(p.name)}</b><span>${p.fromHome != null ? `離家 ${formatDist(p.fromHome)} ・ ` : ''}${ago(p.tst, track.now)}</span></span>
    </button>`).join('');
}

function renderTarget() {
  const people = (track && track.people) || [];
  const p = people.find((x) => x.id === radar.followId);
  const zoomRow = `
    <div class="ctl"><span class="ctl-label">比例</span><div class="seg">
      <button data-nav data-nav-id="radar-out" data-act="radar-zoom" data-delta="-1">縮小</button>
      <button data-nav data-nav-id="radar-in" data-act="radar-zoom" data-delta="1">放大</button>
      <button data-nav data-nav-id="radar-center" data-act="radar-center" ${radar.detached ? '' : 'disabled'}>回到目標</button>
    </div></div>`;
  if (!p) {
    $('target-title').textContent = '目標';
    $('target').innerHTML = `${zoomRow}
      <p class="note">手機裝 OwnTracks，掃家裡電腦上的設定 QR Code（owntracks-…-qr.local.png），位置就會開始回報到這裡。</p>`;
    return;
  }
  $('target-title').textContent = p.name;
  const readings = [
    { label: '離家', value: p.fromHome != null ? formatDist(p.fromHome) : '—' },
    { label: '速度', value: p.vel != null ? `${Math.round(p.vel)} km/h` : '—' },
    { label: '電量', value: p.batt != null ? `${Math.round(p.batt)}%` : '—', max: p.batt },
    { label: '誤差', value: p.acc != null ? `±${Math.round(p.acc)} m` : '—' },
  ];
  $('target').innerHTML = `
    <div class="readings target-readings">${readings.map((r) => `
      <div class="reading"><b>${esc(r.value)}</b><span>${esc(r.label)}</span>${r.max != null ? meter(r.max, 100) : ''}</div>`).join('')}</div>
    <p class="sheet-sub">最後回報：${esc(ago(p.tst, track.now))}</p>
    ${zoomRow}
    <div class="ctl"><button class="btn" data-nav data-nav-id="radar-sethome" data-act="radar-sethome" data-id="${esc(p.id)}">把這裡設為家</button></div>`;
}

// ---------- 戶外：天氣與空氣品質 ----------
const ENV_SHEET = '__env';           // 環境卡用的操作卡代號，裝置 ID 不會長這樣
const OUTDOOR_POLL_MS = 10 * 60e3;   // 家裡也只每 10 分鐘向外拿一次
let outdoor = null;
let outdoorLoading = false;
const fmt = (v, digits = 0) => (v === null || v === undefined ? '—' : Number(v).toFixed(digits));
const hhmm = (iso) => (iso ? String(iso).slice(11, 16) : '');
// 環境部的 AQI 分級：0–50 良好、51–100 普通、101 以上對敏感族群不健康起跳
const aqiLevel = (v) => (v === null || v === undefined ? '' : v <= 50 ? 'good' : v <= 100 ? 'fair' : 'bad');

function renderEnvHud() {
  const el = $('env');
  const o = outdoor;
  if (!o || (!o.now && !o.air)) { el.hidden = true; return; }
  const n = o.now;
  const t = o.today;
  const pop = o.forecast && o.forecast[0] ? o.forecast[0].pop : null;
  const a = o.air;
  el.innerHTML = `
    ${n ? `<b class="env-temp">${fmt(n.temp, 1)}°</b>
    <span class="env-wx">${esc(n.weather || '')}${t && t.min !== null ? `<small>${fmt(t.min)}–${fmt(t.max)}°</small>` : ''}</span>` : ''}
    ${pop !== null ? `<span class="env-wx">${fmt(pop)}%<small>降雨</small></span>` : ''}
    ${a ? `<span class="env-wx lvl-${aqiLevel(a.aqi)}">${esc(a.status)}<small>AQI ${fmt(a.aqi)}</small></span>` : ''}`;
  el.hidden = false;
}

function renderEnvSheet() {
  const o = outdoor;
  if (!o) return;
  const n = o.now;
  const a = o.air;
  const reading = (value, unit, label, cls = '') => `<div class="reading ${cls}"><b>${esc(value)}<small>${esc(unit)}</small></b><span>${esc(label)}</span></div>`;
  $('card').innerHTML = `
    <div class="sheet-head">
      <div><h2 class="sheet-title">戶外 ・ ${esc(o.place)}</h2>
      <p class="sheet-sub">${n ? `${esc(n.station)}站 ${esc(hhmm(n.time))} 觀測 ・ 距家 ${fmt(n.km, 1)} km` : '沒有觀測資料'}</p></div>
    </div>
    ${o.stale ? '<p class="note">暫時拿不到最新資料，先顯示上一份。</p>' : ''}
    ${n ? `<div class="readings env-readings">
      ${reading(fmt(n.temp, 1), '°C', n.weather || '氣溫')}
      ${reading(fmt(n.humidity), '%', '濕度')}
      ${reading(fmt(n.wind, 1), 'm/s', '風速')}
      ${o.today ? reading(`${fmt(o.today.min)}–${fmt(o.today.max)}`, '°', '24 小時內') : ''}
    </div>` : ''}
    ${o.forecast && o.forecast.length ? `<h3 class="env-sub">逐 3 小時預報</h3>
    <div class="env-forecast">${o.forecast.map((p) => `
      <div class="fc ${p.pop >= 50 ? 'is-wet' : ''}"><span class="fc-time">${esc(hhmm(p.start))}</span><b>${fmt(p.temp)}°</b><span class="fc-wx">${esc(p.weather)}</span><span class="fc-pop">${fmt(p.pop)}%</span></div>`).join('')}
    </div>` : ''}
    ${a ? `<h3 class="env-sub">空氣品質 <span class="sheet-sub">${esc(a.site)}測站 ・ ${esc(hhmm(String(a.time).replace(' ', 'T')))} ・ 距家 ${fmt(a.km, 1)} km</span></h3>
    <div class="readings env-readings">
      ${reading(fmt(a.aqi), '', `AQI ${a.status}`, `aqi lvl-${aqiLevel(a.aqi)}`)}
      ${reading(fmt(a.pm25), 'μg/m³', 'PM2.5')}
      ${reading(fmt(a.pm10), 'μg/m³', 'PM10')}
      ${reading(fmt(a.o3), 'ppb', '臭氧')}
    </div>
    ${a.pollutant ? `<p class="sheet-sub">主要污染物：${esc(a.pollutant)}</p>` : ''}` : ''}
    <p class="note">資料來源：中央氣象署、環境部。家裡每 10 分鐘更新一次。</p>`;
}

async function refreshOutdoor() {
  if (outdoorLoading || document.hidden || !source.outdoor) return;
  outdoorLoading = true;
  try {
    outdoor = await source.outdoor();
    keepFocus(() => {
      renderEnvHud();
      if (card && ui.sheetId === ENV_SHEET) renderEnvSheet();
    });
  } catch (e) {
    // 沒設金鑰或來源暫時壞掉：有舊的就留著，沒有就不顯示
    if (!outdoor) $('env').hidden = true;
  } finally {
    outdoorLoading = false;
  }
}

function renderRadar() {
  keepFocus(() => { renderPeople(); renderTarget(); });
}

async function refreshTrack() {
  if (trackLoading || document.hidden || ui.view !== 'radar') return;
  trackLoading = true;
  try {
    track = await source.track();
    for (const p of track.people) {
      if (lastSeen[p.id] && p.tst > lastSeen[p.id]) sfx.move();
      lastSeen[p.id] = p.tst;
    }
    radar.setData(track);
    renderRadar();
  } catch (e) {
    if (!track) $('people').innerHTML = `<p class="devices-empty">${esc(e.message || '讀不到位置')}</p>`;
  } finally {
    trackLoading = false;
  }
}

function setView(view) {
  ui.view = view === 'radar' ? 'radar' : 'home';
  localStorage.setItem('smarthome.view', ui.view);
  $('app').dataset.view = ui.view;
  window.frameElement?.dispatchEvent(new CustomEvent('view', { detail: ui.view })); // 外殼最下面的分頁跟著亮
  clearInterval(trackTimer);
  if (ui.view === 'radar') {
    radar.start();
    renderRadar();
    refreshTrack();
    trackTimer = setInterval(refreshTrack, TRACK_POLL_MS);
  } else {
    radar.stop();
  }
}

function cyclePerson(dir) {
  const people = (track && track.people) || [];
  if (!people.length) return;
  const i = people.findIndex((p) => p.id === radar.followId);
  radar.follow(people[(i + dir + people.length) % people.length].id);
  sfx.move();
  renderRadar();
}

document.addEventListener('click', async (e) => {
  const el = e.target.closest('[data-act]');
  if (!el || el.disabled || el.classList.contains('is-busy')) return;
  const act = el.dataset.act;
  if (act === 'follow') { radar.follow(el.dataset.id); renderRadar(); return; }
  if (act === 'radar-zoom') { radarZoom(Number(el.dataset.delta)); return; }
  if (act === 'radar-center') { radar.recenter(); renderRadar(); return; }
  if (act === 'radar-sethome') {
    const who = track?.people.find((p) => p.id === el.dataset.id)?.name || '';
    if (!await ask('把家設在這裡？', `以後「離家多遠」從${esc(who)}現在的位置算起，原本設的會換掉。`, [{ label: '設為家', primary: true, value: true }, { label: '取消', value: false }])) return;
    el.classList.add('is-busy');
    try {
      await source.setHome(el.dataset.id);
      toast('已把目前位置設為家');
      await refreshTrack();
    } catch (err) {
      toast(err.message || '沒有設定成功', true);
    }
    el.classList.remove('is-busy');
  }
});
// 拖過地圖後「回到目標」要能按
$('radar-view').addEventListener('pointerup', () => setTimeout(renderRadar, 0));

let zoomAcc = 0; // 右搖桿／扳機在雷達頁是縮放：累積到一定量才跳一級
setupNav({
  scope: () => (ui.sheetId ? $('sheet') : $('app')),
  onBack: () => {
    if (closeSheet()) return;
    if (ui.view === 'radar') {
      if (radar.detached) { radar.recenter(); renderRadar(); sfx.back(); } else { setView('home'); sfx.back(); }
      return;
    }
    if (ui.room !== 'all') { ui.room = 'all'; sfx.back(); renderAll(); return; }
    window.frameElement?.dispatchEvent(new CustomEvent('leave'));
  },
  onShoulder: (d) => (ui.view === 'radar' ? cyclePerson(d) : shoulder(d)),
  onMove: () => sfx.move(),
  onTurn: (deg) => {
    if (ui.sheetId) return;
    if (ui.view !== 'radar') { setTurn(turn + deg); return; }
    zoomAcc += deg;
    if (Math.abs(zoomAcc) > 45) { radarZoom(zoomAcc > 0 ? 1 : -1); zoomAcc = 0; }
  },
  onTurnReset: () => {
    if (ui.sheetId) return;
    if (ui.view === 'radar') { radar.recenter(); renderRadar(); } else setTurn(DEFAULT_TURN, true);
  },
  onView: () => { if (!ui.sheetId) { setView(ui.view === 'radar' ? 'home' : 'radar'); sfx.select(); } },
  hintEl: $('pad-hint'),
});

// ---------- 開始與輪詢 ----------
const LAST = 'smarthome.last'; // 上次看到的家：打開先畫這份，再換成現在的
let loading = false;
let retried = false;
let missed = 0, again = 0; // 連不到時先問得勤一點，越問越久：隧道常常只斷幾秒
async function refresh() {
  if (loading || document.hidden) return;
  if (ui.pending.size || document.querySelector('.is-busy')) return; // 正在操作就不要蓋掉畫面
  loading = true;
  clearTimeout(again);
  try {
    ui.home = await source.load();
    if (source.live) localStorage.setItem(LAST, JSON.stringify(ui.home));
    retried = false;
    if (missed) { missed = 0; refreshOutdoor(); refreshTrack(); } // 剛才連不到，天氣和位置也一起補
    $('app').classList.remove('is-old');
    tell(source.live ? '' : '這是示範資料，還沒有基地的鑰匙');
    renderAll();
  } catch (e) {
    if (e.status !== 401 && !retried && await newOrigin()) { // 隧道換了網址
      retried = true;
      loading = false;
      refreshOutdoor();
      refreshTrack();
      refresh();
      return;
    }
    retried = false;
    // 失敗就留著上一屏，只說一句
    const why = e.status === 401 ? '基地的鑰匙不對，請用家裡給的連結重新打開' : `連不到家裡，${ui.home ? '這是上次看到的樣子' : '稍後會自動再試'}`;
    if (ui.home) tell(why); else $('devices').innerHTML = `<p class="devices-empty">${why}</p>`;
    if (e.status !== 401) again = setTimeout(refresh, Math.min(POLL_MS, 1500 * 2 ** missed++));
  } finally {
    loading = false;
  }
}

async function start() {
  if (source.live) {
    try { ui.home = JSON.parse(localStorage.getItem(LAST)); } catch { /* 壞了就當沒有 */ }
    if (!ui.home?.devices) ui.home = null;
    if (ui.home) { $('app').classList.add('is-old'); renderAll(); }
  }
  // 開機：先讓畫面以倒下的姿勢算好樣式，再立起來。
  // 用計時器不用 requestAnimationFrame：分頁在背景時後者不會跑，畫面會一直倒著。
  const rise = () => { getComputedStyle($('plan')).transform; setTimeout(() => $('app').classList.remove('is-booting'), 60); };
  setView(localStorage.getItem('smarthome.view') || 'home');
  if (ui.home) rise();
  refreshOutdoor();
  await refresh();
  rise();
  setInterval(refreshOutdoor, OUTDOOR_POLL_MS);
  if (source.live) setInterval(refresh, POLL_MS);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) { refresh(); refreshOutdoor(); refreshTrack(); } });
}
// 給外殼用：最下面的分頁、返回
window.base = { setView, back: closeSheet };
start();
