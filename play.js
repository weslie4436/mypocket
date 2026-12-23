// 遊戲頁：模擬器是 EmulatorJS（GPL-3.0）＋ mGBA 核心（MPL-2.0），檔案在 ejs/（cairn/PLAN.md D5）。
// 進來：停在上次離開的那一格，手指一碰就繼續；第一次玩就直接開機。
// 離開、切到別的 App、鎖定手機：自動記住當下的畫面。先存這台，再傳回家（saves.js）。
// 遊戲裡自己存的檔以家裡為準（D6）；兩邊都變過才問要用哪一份。
import { $, esc, sheet, ask, toast, wait, hashParams } from './ui.js?v=2612230933';
import './no_zoom.js?v=2612230933';
import { vault } from './vault.js?v=2612230933';
import { covers } from './covers.js?v=2612230933';
import { ICON } from './icons.js?v=2612230933';
import { saves, sha1, zip, canZip, stateOf } from './saves.js?v=2612230933';
import { KEYS, keysFor, gestures, codeOf } from './gba_keys.js?v=2612230933';
import { createPad } from './gba_pad.js?v=2612230933';
import { note as trace } from './diag.js?v=2612230933';

const EJS = { b: 0, select: 2, start: 3, up: 4, down: 5, left: 6, right: 7, a: 8, l: 10, r: 11 };
const DIRS = new Set(['up', 'down', 'left', 'right']);
const emu = () => window.EJS_emulator;
const gm = () => emu().gameManager;
const id = hashParams().get('id') || '';
const keyOnUrl = hashParams().get('k');
sessionStorage.setItem('mypocket.played', '1'); // 不管怎麼退回去，口袋看到就把這一頁整個丟掉
const homeUrl = `./#v=games${keyOnUrl ? `&k=${encodeURIComponent(keyOnUrl)}` : ''}`;
const game = (() => { try { return JSON.parse(localStorage.getItem('mypocket.games') || '{}').games?.find((g) => g.id === id) || {}; } catch { return {}; } })(); // 清單那頁剛拿過
const when = (ms) => { const d = new Date(ms), n = new Date(), hm = `${d.getHours()}:${String(d.getMinutes()).padStart(2, '0')}`; return d.toDateString() === n.toDateString() ? `今天 ${hm}` : `${d.getMonth() + 1}/${d.getDate()} ${hm}`; };

// ---------- 記住的習慣：手的大小、弧線是「人」的，所有遊戲共用；哪一手、哪顆鍵是「這款遊戲」的 ----------
const PREF = 'mypocket.gba', MINE = `mypocket.gba.${id}`;
const desk = matchMedia('(hover: hover) and (pointer: fine)').matches; // 電腦：預設用鍵盤
const read = (k, d) => { try { return { ...d, ...JSON.parse(localStorage.getItem(k) || '{}') }; } catch { return { ...d }; } };
const pref = read(PREF, { mode: desk ? 'keys' : localStorage.getItem('mypocket.hand') === 'right' ? 'right' : 'left', size: 'm', sound: false, arcs: {} });
let mine = read(MINE, {});
const keep = () => { localStorage.setItem(PREF, JSON.stringify(pref)); if (Object.keys(mine).length) localStorage.setItem(MINE, JSON.stringify(mine)); else localStorage.removeItem(MINE); };
const mode = () => mine.mode || pref.mode;

// ---------- 聲音 ----------
// iPhone 要等手指離開才准出聲：模擬器開的音訊環境記下來，手指或鍵盤一動就叫醒
const audio = [];
for (const name of ['AudioContext', 'webkitAudioContext']) {
  const Real = window[name];
  if (Real) window[name] = class extends Real { constructor(...a) { super(...a); audio.push(this); } };
}
for (const ev of ['touchend', 'pointerup', 'keydown']) addEventListener(ev, () => { for (const c of audio) if (c.state !== 'running' && c.state !== 'closed') c.resume().catch(() => {}); }, true);
let ac = null;
function blip(kind) { // 按鍵音（預設關）
  if (!pref.sound) return;
  try {
    ac ??= new (window.AudioContext || window.webkitAudioContext)();
    const [f, d, v] = { step: [1500, 0.018, 0.05], key: [900, 0.022, 0.06], lock: [1250, 0.07, 0.07] }[kind];
    const t = ac.currentTime, o = ac.createOscillator(), g = ac.createGain();
    o.type = 'square';
    o.frequency.value = f;
    g.gain.setValueAtTime(v, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + d);
    o.connect(g).connect(ac.destination);
    o.start(t);
    o.stop(t + d + 0.01);
  } catch { /* 沒有聲音也能玩 */ }
}

// ---------- 控制器 ----------
let phase = 'load'; // load → hold（停在那一格等手指）→ play ⇄ menu
let swallow = false; // 「碰一下繼續」的那一下：拖可以直接走，點不算按鍵，免得一回來就誤按確定
let code = localStorage.getItem(`mypocket.gba.code.${id}`) || '';
const pad = createPad({
  host: $('ctl'), sound: blip,
  out(k, on) {
    if (!emu()?.started) return;
    if (on && (phase !== 'play' || (swallow && !DIRS.has(k)))) return;
    gm().simulateInput(0, EJS[k], on ? 1 : 0);
  },
  tap(what) { if (what === 'menu') openMenu(); else if (phase === 'play') setSpeed(speed === 3 ? 1 : 3); },
  traced(arcs) { pref.arcs = arcs; keep(); },
  stale() { trace('補放按鍵', mode()); },
});
const showPad = () => { document.body.dataset.side = { right: 'right', keys: 'keys' }[mode()] || 'left'; pad.show({ mode: mode(), size: pref.size, arcs: pref.arcs, game: keysFor(code, mine) }); };
showPad();
pad.hint(true);

let speed = 1, runs = 1; // 選的速度、模擬器現在真的在跑的速度
function setSpeed(v) { speed = v; pad.speed(v); applySpeed(); }
async function applySpeed() {
  if (phase !== 'play' || runs === speed) return; // 選單開著時遊戲停著，改了不算數，等繼續玩再套
  const m = gm(), v = speed;
  runs = v;
  m.toggleFastForward(0); m.toggleSlowMotion(0);
  if (v !== 1) { // 先關、改倍率、隔幾格再開，不然會用到上一次的倍率
    await frames(2);
    if (v > 1) m.setFastForwardRatio(v); else m.setSlowMotionRatio(1 / v);
    await wait(75);
    if (phase !== 'play') { runs = 0; return; }
    if (speed === v) { if (v > 1) m.toggleFastForward(1); else m.toggleSlowMotion(1); }
  }
  if (speed !== v) applySpeed();
}

// ---------- 畫面 ----------
const shot = $('shot'), bar = $('load'), note = $('note');
// 最近一格的縮圖。每兩秒抄一次，切走的那一刻才有得存。
// 遊戲畫面送到螢幕之後就清空了，只有畫完的當下抄得到，所以直接掛在「畫」的後面。（以前等下一個畫面格再抄，六十次只抄到一次又不報錯，小圖停在很久以前）
const small = Object.assign(document.createElement('canvas'), { width: 480, height: 320 }), smallCtx = small.getContext('2d');
let hasSmall = false, onDraw = null;
function watchDraw() {
  const c = emu().canvas, gl = c.getContext('webgl2') || c.getContext('webgl');
  if (!gl) return;
  const draw = gl.drawArrays;
  gl.drawArrays = (...a) => { draw.apply(gl, a); if (onDraw) { queueMicrotask(onDraw); onDraw = null; } };
}
const grab = () => new Promise((done) => {
  const end = setTimeout(() => { onDraw = null; done(); }, 120); // 沒在畫就用上一張
  onDraw = () => { clearTimeout(end); try { smallCtx.drawImage(emu().canvas, 0, 0, 480, 320); hasSmall = true; } catch { /* 用上一張 */ } done(); };
});
setInterval(() => { if (phase === 'play' && !document.hidden) grab(); }, 2000);
const jpeg = async () => { if (!hasSmall) return null; const b = await new Promise((r) => small.toBlob(r, 'image/jpeg', 0.82)); return b ? new Uint8Array(await b.arrayBuffer().catch(() => new ArrayBuffer(0))) : null; }; // 小圖讀不出來也要把畫面記下來
const urls = [];
const urlOf = (bytes) => { const u = URL.createObjectURL(new Blob([bytes], { type: 'image/jpeg' })); urls.push(u); return u; };
function cover(rec) { // 還沒好之前先看到的：上次的畫面，沒有就用封面
  if (rec?.shot) { shot.src = urlOf(rec.shot); shot.className = 'last'; shot.hidden = false; }
  else if (game.coverId) covers.get(game.coverId, 512).then((u) => { if (phase === 'load' && !shot.src) { shot.src = u; shot.className = 'cv'; shot.hidden = false; } }).catch(() => {});
}
function reveal() { shot.hidden = bar.hidden = note.hidden = leaveBtn.hidden = true; clearTimeout(slow); }
const progress = (p) => { bar.hidden = false; bar.classList.toggle('run', p == null); bar.style.setProperty('--p', p ?? 0); };
const frames = async (n) => { const f0 = gm().getFrameNum(), t0 = performance.now(); while (gm().getFrameNum() < f0 + n && performance.now() - t0 < 900) await wait(12); };

// 載入時不放按鈕；太久或失敗才出現說明
let slow = 0;
const patience = (text, ms = 4000) => { clearTimeout(slow); slow = setTimeout(() => { note.textContent = text; note.hidden = false; leaveBtn.hidden = false; }, ms); };
const leaveBtn = $('quit');
leaveBtn.onclick = () => exit();
async function stuck(text, retry = true) {
  clearTimeout(slow);
  bar.hidden = true;
  trace('打不開', text);
  const v = await ask('打不開', esc(text), [retry && { label: '再試一次', primary: true, value: 'again' }, { label: '離開', value: 'leave' }].filter(Boolean));
  if (v === 'again') location.reload(); else exit();
}

// ---------- 遊戲檔：留在這台，第二次開不用再下載。家裡換過新的（rev 不同）才重抓 ----------
async function romReady() {
  const cache = await globalThis.caches?.open('mypocket-roms').catch(() => null), key = `./rom-cache/${id}`;
  const blob = await (await cache?.match(key))?.blob();
  if (blob) {
    const sha = await sha1(await blob.arrayBuffer());
    if (game.rev ? game.rev === sha : !game.size || game.size === blob.size) return { blob, sha };
  }
  for (let k = 1, dog; ; k++) try {
    const ctl = new AbortController();
    const wake = () => { patience('家裡還沒回應，再等一下'); clearTimeout(dog); dog = setTimeout(() => ctl.abort(), 20000); }; // 停住二十秒就重抓
    patience('家裡還沒回應，再等一下');
    await vault.ensureTicket(60e3);
    wake();
    const res = await fetch(vault.media(`/m/rom/${id}`, game.rev ? `&r=${game.rev.slice(0, 8)}` : ''), { signal: ctl.signal });
    if (!res.ok) throw Object.assign(new Error(res.status === 404 ? '家裡沒有這款遊戲' : `遊戲下載失敗（${res.status}）`), { status: res.status });
    const total = +res.headers.get('Content-Length') || game.size || 0, reader = res.body.getReader(), parts = [];
    for (let got = 0; ;) {
      const { done, value } = await reader.read();
      if (done) break;
      parts.push(value);
      got += value.length;
      wake();
      note.hidden = leaveBtn.hidden = true;
      if (total) progress(got / total);
    }
    clearTimeout(slow);
    const fresh = new Blob(parts, { type: 'application/octet-stream' });
    if (total && fresh.size < total) throw new Error('遊戲沒有下載完整');
    await cache?.put(key, new Response(fresh)).catch(() => {});
    return { blob: fresh, sha: await sha1(await fresh.arrayBuffer()) };
  } catch (e) {
    if (blob) return { blob, sha: await sha1(await blob.arrayBuffer()) }; // 抓不到新的，先玩舊的
    if (!e.status && e.code !== 'nokey' && k < 4 && await vault.settleIn(20e3)) { progress(null); await wait(400 * k); continue; } // 下載到一半斷線：接上再抓
    throw e.status || e.code === 'nokey' ? e : new Error('連不到家裡，遊戲還沒下載到這台');
  } finally { clearTimeout(dog); }
}

// ---------- 存檔 ----------
let sram = null;   // 這台手上的遊戲存檔 {data, sha, time, base, pending, blank}
let auto = null;   // 上次自動記住的畫面
let romSha = '', held = null, dead = false, touched = false; // touched：這次真的玩過了，才有新畫面可記
let chain = Promise.resolve();
const savedText = () => (!sram || sram.blank ? '' : sram.pending ? '存檔還沒傳回家，連上就會補傳' : `遊戲存檔已傳回家 ${when(sram.base)}`);
async function keepSram(rec) { sram = rec; await saves.put(id, 'sram', rec); }
// 遊戲每次寫入存檔都會來，內容有變才算數
function onSram(data) {
  if (!data?.length) return chain;
  const copy = new Uint8Array(data);
  chain = chain.then(async () => {
    const h = await sha1(copy);
    if (h === sram?.sha) return;
    if (!sram) { await keepSram({ data: copy, sha: h, time: Date.now(), base: 0, pending: false, blank: true }); return; } // 從來沒有存檔：第一次寫出來的是空白檔，不算
    await keepSram({ data: copy, sha: h, time: Date.now(), base: sram.base || 0, pending: true });
    sendSram();
  }).catch((e) => console.error(e));
  return chain;
}
async function sendSram(force = false) {
  const { conflict } = await saves.push(id, 'sram', { force });
  await (chain = chain.then(async () => { sram = (await saves.get(id, 'sram')) || sram; }));
  if (conflict && !dead && phase !== 'load') await settleConflict(conflict);
}
async function askWhich(home) {
  return ask('存檔有兩份', `家裡那份是 ${when(home)} 存的，這台這份是 ${when(sram.time || Date.now())}。要用哪一份繼續？`, [
    { label: `家裡那份（${when(home)}）`, primary: true, value: 'home' }, { label: `這台這份（${when(sram.time || Date.now())}）`, value: 'mine' }]);
}
// 玩到一半發現家裡被別台存過
async function settleConflict(time) {
  const was = phase;
  pause();
  phase = 'menu';
  const v = await askWhich(time);
  if (v === 'home') {
    const h = await saves.home(id, 'sram').catch(() => null);
    if (h) { await capture('prev'); await keepSram({ ...h, base: h.time, pending: false }); writeSram(); gm().restart(); toast('換成家裡那份存檔'); }
  } else if (v === 'mine') await sendSram(true);
  phase = was === 'hold' ? 'hold' : 'play';
  if (phase === 'play') emu().play();
}
function writeSram() {
  const m = gm(), path = m.getSaveFilePath();
  try { m.FS.unlink(path); } catch { /* 本來就沒有 */ }
  m.writeFile(path, sram.data);
  m.loadSaveFiles();
}

// 決定這次用哪一份遊戲存檔
async function pickSram(h) {
  const hs = h?.sram, fromHome = async () => { await keepSram({ data: hs.data, sha: hs.sha, time: hs.time, base: hs.time, pending: false }); };
  if (!h?.ok) return;                                                                          // 連不到：用這台的
  if (!hs) { if (sram && !sram.blank) await keepSram({ ...sram, base: 0, pending: true }); return; } // 家裡沒有：把這台的傳回去
  if (!sram || sram.blank) return fromHome();
  if (sram.sha === hs.sha) return keepSram({ ...sram, base: hs.time, pending: false, conflict: 0 });
  if (hs.time <= sram.base) return;                                                            // 家裡沒變過，這台的比較新
  if (!sram.pending) return fromHome();                                                        // 這台沒動過，家裡的比較新
  clearTimeout(slow);
  if (await askWhich(hs.time) === 'mine') await keepSram({ ...sram, base: hs.time, conflict: 0 }); else await fromHome();
}

// 把當下的畫面記下來。畫面、遊戲存檔同一刻拿，下次才接得上
async function capture(kind = 'auto') {
  if (dead || !emu()?.started || phase === 'load' || (!touched && kind[0] !== 's')) return null; // 還停在上次那一格，沒有新東西
  const m = gm();
  let raw, file = null;
  try { raw = m.getState(); } catch { return null; }
  try { file = m.getSaveFile(true); } catch { /* 這款沒有存檔 */ }
  if (file) file = new Uint8Array(file);
  const time = Date.now();
  const [state, pic, sum] = await Promise.all([zip(raw), jpeg(), file?.length ? sha1(file) : '']);
  await chain;
  const old = kind === 'auto' ? auto : await saves.get(id, kind);
  const rec = { state, gz: canZip, shot: pic, time, rom: romSha, sram: sum, srv: old?.srv || 0, pending: true };
  await saves.put(id, kind, rec);
  if (kind === 'auto') auto = rec;
  return rec;
}
async function sendAll() {
  await sendSram();
  for (const k of ['auto', 'prev', 's1', 's2']) await saves.push(id, k);
  const a = await saves.get(id, 'auto');
  if (a?.time === auto?.time) auto = a; // 記得家裡那份的時間，下次才知道別台有沒有玩過
}

// ---------- 開始 ----------
async function askHome() {
  const idx = vault.api('/api/games/index', { timeout: 8000 }).then((d) => { const g = d.games.find((x) => x.id === id); saves.wide = !!g?.saves; return g; }).catch(() => null);
  try { return { ok: true, sram: await saves.home(id, 'sram'), idx }; } catch (e) { return { ok: false, idx, nokey: e.code === 'nokey' }; }
}
async function main() {
  if (!id) return stuck('沒有指定遊戲', false);
  trace('開', id);
  document.title = game.name || 'GBA';
  progress(null);
  [sram, auto] = await Promise.all([saves.get(id, 'sram'), saves.get(id, 'auto')]);
  cover(auto);
  const home = askHome();
  if (!vault.key && !sram) return stuck('還沒有入口鑰匙，請從口袋的入口網址打開一次', false);
  const rom = await romReady();
  trace('遊戲檔好了');
  romSha = rom.sha;
  code = await codeOf(rom.blob);
  localStorage.setItem(`mypocket.gba.code.${id}`, code);
  showPad();
  progress(null);
  let first = null;
  const known = sram || localStorage.getItem(`mypocket.sync.${id}`); // 上一版也存過
  if (!known) { // 這台沒玩過：一定要先問到家裡有沒有存檔，不然會從空的開始
    patience('正在向家裡拿存檔', 3000);
    first = await home;
    for (let k = 1; !first.ok && !first.nokey && k < 4 && await vault.settleIn(20e3); k++) { await wait(300 * k); first = await askHome(); } // 剛好斷線：接上再問，不用跳出來
    for (; !first.ok; first = await askHome()) {
      const v = await ask('拿不到家裡的存檔', '連不到家裡。現在開始會是全新的進度；之後連上，如果家裡有存檔會再問你。', [{ label: '再試一次', primary: true, value: 'again' }, { label: '直接玩', value: 'go' }, { label: '離開', value: 'leave' }]);
      if (v === 'leave') return exit();
      if (v === 'go') break;
    }
    await pickSram(first);
  }
  launch(rom.blob, first || home);
}

function launch(blob, home) {
  const file = `/data/saves/mGBA/${id}.srm`; // 模擬器每個核心一個資料夾。萬一哪天換了名字，begin() 還會再比一次、補放
  let legacy = false;
  Object.assign(window, {
    EJS_player: '#game', EJS_core: 'gba', EJS_pathtodata: './ejs/',
    EJS_gameUrl: URL.createObjectURL(blob), EJS_gameName: `${id}.gba`, EJS_gameID: id,
    EJS_language: 'zh-TW', EJS_color: '#9fe7ff', EJS_backgroundColor: '#000000',
    EJS_startOnLoaded: true, EJS_threads: false, EJS_CacheLimit: 0,
    EJS_defaultOptions: { 'save-save-interval': '30', 'virtual-gamepad': 'disabled' },
    EJS_Buttons: { netplay: false, cheat: false, saveSavFiles: false, loadSavFiles: false, exitEmulation: false },
  });
  window.EJS_ready = () => {
    emu().checkStarted = () => {}; // 它原本會蓋一塊「點一下繼續」，聲音我們自己叫醒
    // 快轉、慢動作時不要在畫面角落寫字（快轉鍵自己會亮）。模擬器載入核心時會改這個欄位，所以用唯讀的
    Object.defineProperty(emu(), 'retroarchOpts', { get: () => [{ title: '', name: 'video_font_enable', options: {}, default: 'false', isString: false }], set() {} });
    emu().on('saveDatabaseLoaded', (FS) => { // 開機前就把存檔放好，不用開兩次機
      legacy = !sram && FS.analyzePath(file).exists;
      if (sram?.data && !legacy) gm().writeFile(file, sram.data);
    });
  };
  window.EJS_onGameStart = () => begin(home, legacy).catch((e) => { console.error(e); reveal(); phase = 'play'; });
  setTimeout(() => { if (!emu()?.started) stuck('模擬器沒有打開'); }, 40000);
  const s = document.createElement('script');
  s.src = './ejs/loader.js?v=2612230933';
  document.body.appendChild(s);
}

async function begin(home, legacy) {
  if (gone) return;
  const e = emu(), m = gm(), path = m.getSaveFilePath();
  trace('模擬器開了');
  if (sram || auto || legacy) e.pause(); // 要接哪裡還沒決定，先別讓開機畫面跑下去
  e.toggleVirtualGamepad?.(false);
  watchDraw();
  e.canvas.addEventListener('webglcontextlost', () => { if (gone) return; trace('畫面被收走'); lost = true; if (!document.hidden) again(); });
  const onDisk = m.FS.analyzePath(path).exists ? new Uint8Array(m.FS.readFile(path)) : null, diskSha = onDisk ? await sha1(onDisk) : '';
  if (!sram && legacy && onDisk) { // 上一版的存檔：接過來用
    const o = read(`mypocket.sync.${id}`, { base: 0, pending: false, sha: '' });
    await keepSram({ data: onDisk, sha: diskSha, time: o.base || Date.now(), base: o.base, pending: o.pending || diskSha !== o.sha });
  }
  // 家裡有沒有比較新的：這台有存檔就最多等兩秒半，先玩要緊，之後傳檔時家裡還會再比一次
  const h = await Promise.race([Promise.resolve(home), wait(sram ? 2500 : 20000)]);
  await pickSram(h);
  const swap = sram && sram.sha !== diskSha;
  if (swap) writeSram();
  e.on('saveSaveFiles', (d) => { if (!dead) onSram(d); });

  // 接哪一張畫面：要同一版遊戲、同一份存檔，才不會拿舊畫面蓋掉新進度
  const fits = (r) => r && r.rom === romSha && r.sram === (sram?.sha || '');
  let from = fits(auto) ? auto : null;
  const g = h && (await Promise.race([h.idx, wait(1200)]));
  if (g?.saves?.auto > (auto?.srv || 0)) { // 別台後來也玩過
    const other = await Promise.race([saves.home(id, 'auto').catch(() => null), wait(2500)]);
    if (fits(other) && other.time > (from?.time || 0)) from = other;
  }
  if (auto && from !== auto) { await saves.put(id, 'prev', { ...auto, srv: 0, pending: true }); if (auto.rom !== romSha) toast('遊戲更新過，從存檔開始'); }
  if (from) {
    if (from !== auto) { auto = from; await saves.put(id, 'auto', from); }
    held = await stateOf(from);
    m.loadState(held);
    e.play();
    await frames(6);
    e.pause();
    reveal();
    if (eager) resume(); else hold();
  } else {
    if (swap) m.restart();
    e.play();
    reveal();
    phase = 'play';
    touched = true;
    pad.hint(true);
    setTimeout(() => pad.hint(false), 9000);
    setTimeout(() => { if (audio.some((c) => c.state === 'suspended')) toast('碰一下就有聲音'); }, 900);
  }
  trace('好了', mode());
  sendAll();
}

// ---------- 停住、繼續 ----------
let eager = false, lost = false;
function hold() { phase = 'hold'; $('hold').hidden = false; pad.hint(true); }
function pause() { pad.release(); if (emu()?.started) emu().pause(); }
function resume() {
  if (lost) return again();
  $('hold').hidden = true;
  if (held) { gm().loadState(held); held = null; }
  phase = 'play';
  touched = true;
  emu().play();
  applySpeed();
  emu().elements.parent.focus?.();
  setTimeout(() => { if (phase === 'play') pad.hint(false); }, 7000);
}
function again() { // 畫面被 iPhone 收走了：重開一次，會停在剛才記住的那一格
  const t = +sessionStorage.getItem('mypocket.again') || 0;
  if (Date.now() - t < 15000) return stuck('畫面被手機收走了');
  sessionStorage.setItem('mypocket.again', String(Date.now()));
  location.reload();
}
function wake(e) {
  if (e.target.closest?.('[data-tap], .sheet, .sheet-backdrop, .trace, #quit')) return;
  if (phase === 'load') { eager = e.type !== 'keydown' || eager; return; }
  if (phase !== 'hold') return;
  swallow = true;
  const off = () => { swallow = false; for (const k of ['pointerup', 'pointercancel', 'keyup']) removeEventListener(k, off); };
  for (const k of ['pointerup', 'pointercancel', 'keyup']) addEventListener(k, off);
  resume();
}
addEventListener('pointerdown', wake, true);
addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && (phase === 'play' || phase === 'hold')) { e.preventDefault(); e.stopPropagation(); openMenu(); } else wake(e);
}, true);
// 遊戲裡不要被左緣滑回上一頁、不要拖動整頁
document.addEventListener('touchstart', (e) => { if (e.cancelable && !e.target.closest('button, .sheet, .sheet-backdrop')) e.preventDefault(); }, { passive: false });

document.addEventListener('visibilitychange', async () => {
  if (document.hidden) {
    trace('切走');
    if (phase !== 'play' && phase !== 'menu') return;
    const p = capture();
    if (phase === 'play') { pause(); hold(); }
    await p;
    sendAll();
  } else if (lost) again();
});
addEventListener('pagehide', (e) => { if (!dead) { trace('滑走'); capture().catch(() => {}); dead = true; } if (e.persisted) unload(); });
addEventListener('beforeunload', () => { if (!dead) { capture().catch(() => {}); dead = true; } }); // 模擬器自己會在這時候重開機收尾，要搶在它前面記
addEventListener('pageshow', (e) => { if (e.persisted) location.reload(); });
addEventListener('hashchange', () => location.reload()); // 同一頁換了一款遊戲的網址
addEventListener('error', (e) => { if (!gone) trace('錯', e.message); });
addEventListener('unhandledrejection', (e) => { if (!gone) trace('錯', e.reason?.message || e.reason); });

// 離開這一頁時把模擬器整個收掉。iPhone 會把整頁凍起來留在背後，繪圖、聲音、資料庫都還佔著，下一款遊戲就容易卡死
let gone = false;
function unload() {
  if (gone) return;
  gone = dead = true;
  const e = emu();
  if (!e) return;
  try { pad.release(); e.gameManager?.toggleMainLoop(0); } catch { /* 還沒開好 */ }
  for (const c of audio) c.close().catch(() => {});
  try { (e.canvas.getContext('webgl2') || e.canvas.getContext('webgl'))?.getExtension('WEBGL_lose_context')?.loseContext(); } catch { /* 沒有就算了 */ }
}

let leaving = false;
async function leave() {
  if (leaving) return;
  leaving = true;
  pause();
  document.body.classList.add('leaving');
  await Promise.race([capture().catch(() => {}), wait(1800)]);
  trace('離開');
  exit();
}
function exit() {
  unload();
  if (sessionStorage.getItem('mypocket.wall') === '1' && history.length > 1) { sessionStorage.removeItem('mypocket.wall'); history.back(); setTimeout(() => location.replace(homeUrl), 1200); } else location.replace(homeUrl);
}

// ---------- 選單：從下面出來，每一列都夠大 ----------
let page = null; // 現在開著的那一張
function show(html, cls, bind) {
  const p = sheet(html, { cls });
  page = p;
  p.el.addEventListener('click', bind);
  p.done.then(() => { p.el.removeEventListener('click', bind); if (page === p) { page = null; if (!leaving) resume(); } });
  return p;
}
const seg = (k, name, items, now) => `<div class="g-row"><span>${name}</span><div class="seg" role="group" aria-label="${name}">${items.map(([v, s]) => `<button type="button" data-set="${k}" data-v="${v}" aria-pressed="${String(now) === String(v)}">${s}</button>`).join('')}</div></div>`;
async function openMenu() {
  if (phase !== 'play' && phase !== 'hold') return;
  const playing = phase === 'play';
  phase = 'menu';
  $('hold').hidden = true;
  pad.release();
  if (playing) await grab();
  pause();
  mainPage();
}
function mainPage() {
  const drawn = pref.arcs[mode()] ? 'draw' : 'auto', t = savedText(), one = mode() === 'left' || mode() === 'right';
  show(`<h3>${esc(game.name || 'GBA')}</h3>${t ? `<p class="g-saved">${t}</p>` : ''}
    ${seg('mode', '操作', [desk && ['keys', '鍵盤'], ['left', '左手'], ['both', '兩手'], ['right', '右手']].filter(Boolean), mode())}
    ${mode() === 'keys' ? '' : seg('size', '按鍵大小', [['s', '小'], ['m', '中'], ['l', '大']], pref.size)}
    ${!one ? '' : seg('pos', '按鍵位置', [['auto', '預設'], ['draw', '用拇指畫']], drawn)}
    ${seg('speed', '速度', [[0.67, '慢'], [1, '正常'], [2, '2 倍'], [3, '3 倍'], [4, '4 倍']], speed)}
    ${mode() === 'keys' ? '' : seg('sound', '按鍵音', [['on', '開'], ['off', '關']], pref.sound ? 'on' : 'off')}
    <div class="g-more"><button class="btn" data-go="slots" type="button">讀取點</button>${!one ? '' : '<button class="btn" data-go="keys" type="button">換按鍵</button>'}<button class="btn" data-go="restart" type="button">重新開始</button></div>
    <div class="g-pair"><button class="btn" data-go="leave" type="button">離開</button><button class="btn primary" data-go="play" type="button">繼續玩</button></div>`, 'gm', async (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    const { set, v, go } = b.dataset;
    if (go === 'play') page.close();
    else if (go === 'leave') leave();
    else if (go === 'slots') slotsPage();
    else if (go === 'keys') keysPage();
    else if (go === 'restart') {
      page = null;
      if (await ask('重新開始？', '回到開機畫面。現在的畫面會留在「讀取點」裡。', [{ label: '重新開始', primary: true, value: 1 }, { label: '取消', value: 0 }])) { await capture('prev'); held = null; gm().restart(); resume(); } else mainPage();
    } else if (set === 'mode') { mine.mode = pref.mode = v; keep(); trace('換手', v); showPad(); mainPage(); }
    else if (set === 'size') { pref.size = v; keep(); showPad(); press(b); }
    else if (set === 'speed') { setSpeed(+v); press(b); }
    else if (set === 'sound') { pref.sound = v === 'on'; keep(); press(b); blip('key'); }
    else if (set === 'pos') {
      if (v === 'auto') { delete pref.arcs[mode()]; keep(); showPad(); press(b); return; }
      const p = page;
      page = null;
      p.close();
      const ok = await pad.startTrace();
      if (ok) toast('按鍵照你的拇指排好了，不順就再畫一次');
      hold();
    }
  });
}
const press = (b) => b.parentElement.querySelectorAll('button').forEach((x) => x.setAttribute('aria-pressed', x === b));

// ---------- 讀取點 ----------
async function slotsPage() {
  const NAME = { auto: '上次離開', prev: '上一個畫面', s1: '讀取點 1', s2: '讀取點 2' };
  const recs = {};
  await Promise.all(Object.keys(NAME).map(async (k) => { recs[k] = await saves.get(id, k); }));
  const row = (k) => { const r = recs[k], own = k[0] === 's'; return !r && !own ? '' : `<div class="g-slot"><span class="pic">${r?.shot ? `<img src="${urlOf(r.shot)}" alt="">` : ''}</span><span class="tx"><b>${NAME[k]}</b><small>${r ? when(r.time) : '空的'}</small></span>${own ? `<button class="btn small" data-save="${k}" type="button">存</button>` : ''}<button class="btn small" data-load="${k}" type="button"${r ? '' : ' disabled'}>讀</button></div>`; };
  const html = () => `<h3>讀取點</h3><div class="g-slots">${['s1', 's2', 'auto', 'prev'].map(row).join('')}</div><div class="g-pair"><button class="btn" data-back type="button">返回</button><button class="btn primary" data-play type="button">繼續玩</button></div>`;
  const p = show(html(), 'gm', async (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    if ('back' in b.dataset) return mainPage();
    if ('play' in b.dataset) return page.close();
    const k = b.dataset.save || b.dataset.load, r = recs[k];
    if (b.dataset.save) {
      page = null;
      if (r && !await ask(`蓋掉${NAME[k]}？`, `${when(r.time)} 存的會換成現在的畫面。`, [{ label: '蓋掉', primary: true, value: 1 }, { label: '取消', value: 0 }])) return slotsPage();
      if (await capture(k)) { toast('存好了'); saves.push(id, k); } else toast('沒有存成功', true);
      return slotsPage();
    }
    if (r.rom && r.rom !== romSha) { page = null; if (!await ask('遊戲更新過', '這一格是舊版遊戲的畫面，讀了可能會壞掉。', [{ label: '還是要讀', value: 1 }, { label: '取消', primary: true, value: 0 }])) return slotsPage(); }
    const raw = await stateOf(r);
    if (k !== 'prev') await capture('prev'); // 讀錯了還回得來
    held = raw;
    page = null;
    p.close();
    resume();
    toast(`回到 ${when(r.time)}`);
  });
  // 別台存的、舊版的那一格：慢慢補上來
  const g = await vault.api('/api/games/index', { timeout: 6000 }).then((d) => d.games.find((x) => x.id === id)).catch(() => null);
  let more = false;
  for (const k of ['s1', 's2']) if (g?.saves?.[k] > (recs[k]?.srv || 0) && !recs[k]?.pending) { const r = await saves.home(id, k).catch(() => null); if (r) { recs[k] = r; await saves.put(id, k, r); more = true; } }
  if (!recs.s1 && (g ? g.saves?.state || !g.saves : false)) { const r = await saves.home(id, 'state').catch(() => null); if (r) { recs.s1 = r; more = true; } }
  if (more && page === p) p.el.querySelector('.g-slots').innerHTML = ['s1', 's2', 'auto', 'prev'].map(row).join('');
}

// ---------- 換按鍵：手勢對哪顆、弧線上放哪幾顆。只影響這一款 ----------
function keysPage() {
  const g = keysFor(code, mine), names = g.names;
  const label = (k) => (k ? `<b>${KEYS[k]}</b>${names[k] ? `<small>${names[k]}</small>` : ''}` : '<small>沒有</small>');
  show(`<h3>換按鍵</h3><div class="g-keys">
    ${g.type === 'beat' ? '' : seg('move', '拖', [['step', '一格一格走'], ['stick', '按著走']], g.move)}
    ${gestures(code, mine).map(([k, n]) => `<button class="g-key" data-g="${k}" type="button"><span>${n}</span>${label(g.now[k])}</button>`).join('')}
    ${g.arc.map((x, i) => `<button class="g-key" data-i="${i}" type="button"><span>圓鍵 ${i + 1}</span>${label(x.k)}${x.lock ? `<em>${x.lock === 'turbo' ? '長押連發' : '長押鎖住'}</em>` : ''}</button>`).join('')}
    ${g.arc.length < 6 ? `<button class="g-key" data-i="${g.arc.length}" type="button"><span>再加一顆</span><b>＋</b></button>` : ''}</div>
    <div class="g-more"><button class="btn" data-reset type="button">恢復預設</button></div>
    <div class="g-pair"><button class="btn" data-back type="button">返回</button><button class="btn primary" data-play type="button">繼續玩</button></div>`, 'gm', (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    if ('back' in b.dataset) return mainPage();
    if ('play' in b.dataset) return page.close();
    if ('reset' in b.dataset) { mine = mine.mode ? { mode: mine.mode } : {}; keep(); showPad(); return keysPage(); }
    if (b.dataset.set === 'move') { mine.move = b.dataset.v; keep(); showPad(); return keysPage(); }
    if (b.dataset.g) pickKey(b.dataset.g, g.now[b.dataset.g], names); else pickSlot(+b.dataset.i, g, names);
  });
}
const keyGrid = (list, now, names, none) => `<div class="g-grid">${list.map((k) => `<button class="btn${now === k ? ' on' : ''}" data-k="${k}" type="button"><b>${KEYS[k]}</b>${names[k] ? `<small>${names[k]}</small>` : ''}</button>`).join('')}<button class="btn${now ? '' : ' on'}" data-k="" type="button"><small>${none}</small></button></div>`;
function pickKey(what, now, names) {
  show(`<h3>${gestures(code, mine).find(([k]) => k === what)[1]}</h3>${keyGrid(['a', 'b', 'l', 'r', 'select', 'start', 'up'], now, names, '沒有')}`, 'gm', (e) => {
    const b = e.target.closest('[data-k]');
    if (!b) return;
    mine[what] = b.dataset.k || null;
    keep(); showPad(); keysPage();
  });
}
function pickSlot(i, g, names) {
  const arc = g.arc.map(({ k, lock }) => ({ k, lock })), now = arc[i] || { k: '', lock: '' };
  const done = () => { mine.arc = arc.filter((x) => x?.k); keep(); showPad(); keysPage(); };
  show(`<h3>圓鍵 ${i + 1}</h3>${keyGrid(['a', 'b', 'l', 'r', 'select', 'start', 'ff', 'up', 'down', 'left', 'right'], now.k, names, '拿掉')}
    ${now.k && now.k !== 'ff' && now.k !== 'start' ? seg('lock', '長押', [['', '沒有'], ['hold', '一直按著'], ['turbo', '自動連發']], now.lock || '') : ''}`, 'gm', (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    if ('k' in b.dataset) { arc[i] = b.dataset.k ? { k: b.dataset.k, lock: b.dataset.k === now.k ? now.lock : '' } : null; done(); }
    else if (b.dataset.set === 'lock') { arc[i] = { ...now, lock: b.dataset.v }; done(); }
  });
}

$('hold').innerHTML = `${ICON.play}<span>碰一下繼續</span>`;
window.__gba = { get phase() { return phase; }, get sram() { return sram; }, get auto() { return auto; }, get speed() { return speed; }, get code() { return code; }, pad, saves, capture, leave, openMenu, pref, get mine() { return mine; } }; // 測試用
main().catch((e) => { console.error(e); stuck(/[\u4e00-\u9fff]/.test(e.message) ? e.message : '這次沒有打開，再試一次看看'); }); // 瀏覽器自己的英文訊息不給人看
