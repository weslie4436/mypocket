// 音樂播放引擎：整個門面唯一的 <audio>（cairn/PLAN.md D2）。
// 背景播放的重點：
// - ended 事件裡「立刻」換 src 並 play()，中間不能等任何網路請求（鎖定畫面沒有使用者手勢）。
//   所以播放順序、每首的網址、媒體票都事先備好；票剩不到 1 小時就在背景先換。
// - 不用 Web Audio 播音樂；Media Session 給鎖定畫面與控制中心按鈕。
// 播放規則（照一般播放軟體）：
// - 從哪張唱片點的，就照那張往下播（from＝來源）；自己插播的排在它前面。
// - 播放模式一顆鍵輪流切：順序循環 → 單曲循環 → 隨機循環。換一張唱片時單曲循環自動解除。
// - 隨機循環整輪播完再打亂一次；播超過 3 秒按上一首回到開頭。
import { vault } from './vault.js?v=2612222038';
import { crate, variety, freshStart, radio } from './crate.js?v=2612222038';

const STORE = 'mypocket.player';
const COUNT_SEC = 30; // 聽超過這麼久才算聽過一次
const audio = document.getElementById('audio');
const listeners = new Set();

export const player = {
  audio,
  tracks: new Map(), // id → 曲目
  base: [],          // 這張唱片的原順序
  queue: [],         // 實際播放順序（隨機時是打亂後的）
  idx: -1,
  manual: 0,         // 緊接在目前這首後面、使用者自己插播的有幾首
  from: { key: '', name: '', loose: false }, // 從哪裡點的；loose＝播完一輪要重新洗牌（隨機聽那類）
  shuffle: false,
  repeat: 'all',
  startAt: 0,        // 還原進度用：下次載入時跳到這裡
  retries: 0,
  wantPlay: false,   // 使用者想不想讓它播（出錯重接時用）
  touched: false,    // 這次打開之後有沒有播過（首頁要不要放那顆黑膠）
  updated: 0,
  frozen: false,     // 瀏覽器說在播、聲音其實停著（來電、別的 App 搶走聲音）

  get current() { return this.tracks.get(this.queue[this.idx]) || null; },
  get mode() { return this.shuffle ? 'shuffle' : this.repeat === 'one' ? 'one' : 'all'; },
  get playing() { return !audio.paused && !audio.ended && !this.frozen; },

  on(fn) { listeners.add(fn); return () => listeners.delete(fn); },
  emit(what) { listeners.forEach((fn) => { try { fn(what); } catch (e) { console.error(e); } }); },

  setLibrary(list) {
    this.tracks = new Map(list.map((t) => [t.id, t]));
    if (!list.length) { this.emit('library'); return; } // 家裡的音樂碟沒掛上：清單先留著，不要清空
    // 曲庫變了：清單裡已經不存在的歌拿掉，位置跟著往前挪
    const has = (id) => this.tracks.has(id);
    const curGone = !has(this.queue[this.idx]);
    const before = this.queue.slice(0, Math.max(0, this.idx)).filter(has).length;
    const manual = this.queue.slice(this.idx + 1, this.idx + 1 + this.manual).filter(has).length;
    this.base = this.base.filter(has);
    this.queue = this.queue.filter(has);
    this.manual = manual;
    this.idx = this.idx < 0 || !this.queue.length ? -1 : Math.min(before, this.queue.length - 1);
    if (curGone) this.startAt = 0;
    this.emit('library');
  },

  // 開始播一張：ids＝它的順序，id＝從哪首開始（沒給＝第一首；隨機就挑一首最近沒聽的）。
  // shuffle：true／false＝指定，null＝照目前的播放模式；fixed＝給的順序就是要播的順序，不再打亂
  start({ key = '', name = '', ids, id = null, shuffle = null, fixed = false, loose = false }) {
    if (!ids?.length) return;
    if (shuffle !== null) this.shuffle = shuffle;
    this.repeat = 'all';
    const extra = this.queue.slice(this.idx + 1, this.idx + 1 + this.manual); // 插播過的留著
    const mix = this.shuffle && !fixed;
    const first = id || (mix ? freshStart(ids) : ids[0]);
    this.from = { key, name, loose };
    this.base = ids.slice();
    this.queue = (mix ? variety(ids, first) : ids).filter((x) => x === first || !extra.includes(x));
    this.idx = Math.max(0, this.queue.indexOf(first));
    this.manual = extra.length;
    if (extra.length) this.queue.splice(this.idx + 1, 0, ...extra);
    crate.touch(crate.record(key) ? key : crate.keyOf(first));
    this.load(true);
  },

  // 換 src。同步完成，不等網路（ended 裡也會叫）。at＝從第幾秒開始
  load(autoplay, at = 0) {
    const t = this.current;
    if (!t) return;
    this.retries = 0;
    this.counted = false;
    this.startAt = at;
    audio.src = vault.media(`/m/music/${t.id}`);
    this.wantPlay = !!autoplay;
    if (autoplay) {
      this.touched = true;
      const p = audio.play();
      if (p) p.catch((e) => { if (e.name !== 'AbortError') this.emit('blocked'); });
    }
    this.mediaSession();
    this.save();
    this.emit('track');
    // 票快到期就在背景先換好，下一首不用等
    vault.ensureTicket(3600e3).catch(() => {});
  },

  toggle() {
    if (!this.current) return;
    if (!audio.src || audio.error) { this.load(true, this.startAt); return; }
    if (this.frozen) { this.frozen = false; audio.pause(); } // 卡住的要先停再播才會重新出聲
    if (audio.paused) {
      this.wantPlay = true;
      this.touched = true;
      const p = audio.play();
      if (p) p.catch((e) => { if (e.name !== 'AbortError') this.emit('blocked'); });
    } else { this.wantPlay = false; audio.pause(); }
  },

  next(auto = false) {
    if (!this.queue.length) return;
    if (auto && this.repeat === 'one') {
      audio.currentTime = 0;
      this.counted = false;
      audio.play().catch(() => {});
      return;
    }
    if (this.idx + 1 >= this.queue.length) {
      // 一輪播完：隨機的重新打亂（不要剛播完的又排第一），照順序的回到開頭
      if ((this.shuffle || this.from.loose) && this.base.length > 1) {
        const last = this.queue[this.idx];
        this.queue = variety(this.base);
        if (this.queue[0] === last) this.queue.push(this.queue.shift());
      }
      this.idx = 0;
      this.manual = 0;
    } else {
      this.idx++;
      if (this.manual > 0) this.manual--;
    }
    this.load(true);
  },

  prev() {
    if (!this.queue.length) return;
    if (audio.currentTime > 3) { audio.currentTime = 0; return; }
    this.idx = (this.idx - 1 + this.queue.length) % this.queue.length;
    this.manual = 0;
    this.load(true);
  },
  // 直接跳到清單裡的第 i 首（播放頁翻唱片、接下來那頁點一首）
  jump(i) {
    if (i < 0 || i >= this.queue.length || i === this.idx) return;
    const passed = i - this.idx;
    this.manual = passed > 0 ? Math.max(0, this.manual - passed) : 0;
    this.idx = i;
    this.load(true);
  },
  // 插播：front＝馬上下一首，否則排在已經插播的後面
  enqueue(id, front = true) {
    if (!this.tracks.has(id)) return;
    if (!this.current) { this.start({ key: crate.keyOf(id), name: this.tracks.get(id).title, ids: radio(id), id, fixed: true, loose: true }); return; }
    const later = this.queue.indexOf(id, this.idx + 1);
    if (later > 0) { if (later <= this.idx + this.manual) this.manual--; this.queue.splice(later, 1); }
    this.queue.splice(this.idx + 1 + (front ? 0 : this.manual), 0, id);
    this.manual++;
    this.save();
    this.emit('queue');
  },
  drop(i) {
    if (i <= this.idx || i >= this.queue.length) return;
    if (i <= this.idx + this.manual) this.manual--;
    this.queue.splice(i, 1);
    this.save();
    this.emit('queue');
  },

  seek(sec) {
    if (!isFinite(audio.duration)) return;
    audio.currentTime = Math.max(0, Math.min(audio.duration - 0.25, sec));
  },

  // 照目前的 base 與隨機與否重排，正在播的那首和插播的留著
  rebuild() {
    const cur = this.queue[this.idx];
    if (this.base.length && cur) {
      const extra = this.queue.slice(this.idx + 1, this.idx + 1 + this.manual);
      const rest = this.base.filter((id) => !extra.includes(id));
      if (this.shuffle) this.queue = variety(rest, cur);
      else this.queue = rest.includes(cur) ? rest : [cur, ...rest];
      this.idx = this.queue.indexOf(cur);
      if (extra.length) this.queue.splice(this.idx + 1, 0, ...extra);
    }
    this.save();
    this.emit('state');
    this.emit('queue');
  },
  setShuffle(on) { this.shuffle = on; if (on) this.repeat = 'all'; this.rebuild(); },
  cycleMode() {
    const next = { all: 'one', one: 'shuffle', shuffle: 'all' }[this.mode];
    this.repeat = next === 'one' ? 'one' : 'all';
    if (this.shuffle !== (next === 'shuffle')) this.setShuffle(next === 'shuffle');
    else { this.save(); this.emit('state'); }
  },

  mediaSession() {
    const ms = navigator.mediaSession;
    const t = this.current;
    if (!ms || !t || typeof MediaMetadata === 'undefined') return;
    const art = t.coverId ? [
      { src: vault.cover(t.coverId, 512), sizes: '512x512', type: 'image/jpeg' },
      { src: vault.cover(t.coverId, 256), sizes: '256x256', type: 'image/jpeg' },
    ] : [{ src: new URL('icons/apple-touch-icon.png', location.href).href, sizes: '180x180', type: 'image/png' }];
    ms.metadata = new MediaMetadata({ title: t.title, artist: t.artist, album: t.album, artwork: art });
  },

  positionState() {
    const ms = navigator.mediaSession;
    if (!ms || !ms.setPositionState || !isFinite(audio.duration) || !audio.duration) return;
    try { ms.setPositionState({ duration: audio.duration, position: Math.min(audio.currentTime, audio.duration), playbackRate: audio.playbackRate || 1 }); } catch { /* 有些瀏覽器不收 */ }
  },

  snapshot() {
    return { base: this.base, queue: this.queue, idx: this.idx, manual: this.manual, from: this.from, shuffle: this.shuffle, repeat: this.repeat,
      pos: Math.floor(this.startAt || audio.currentTime || 0), updated: this.updated };
  },
  save() {
    this.updated = Date.now();
    try { localStorage.setItem(STORE, JSON.stringify(this.snapshot())); } catch { /* 空間滿 */ }
    clearTimeout(this._homeTimer);
    this._homeTimer = setTimeout(() => this.saveHome(), 8000);
  },
  // 小狀態同步一份回家（D6）：換裝置、Safari 清掉儲存都接得回來。喜歡、歌單、聽過幾次也一起
  async saveHome() {
    if (!vault.key || !vault.online) return;
    try {
      const home = await vault.api('/api/state');
      const data = { ...(home.data || {}), player: this.snapshot(), crate: crate.snapshot() };
      await vault.api('/api/state', { method: 'PUT', body: data });
    } catch { /* 下次再存 */ }
  },
  restore(s) {
    if (!s || !Array.isArray(s.queue)) return false;
    this.base = s.base || s.queue;
    this.queue = s.queue;
    this.idx = typeof s.idx === 'number' ? s.idx : -1;
    this.manual = s.manual || 0;
    this.from = s.from?.key != null ? s.from : { key: '', name: '', loose: false };
    this.shuffle = !!s.shuffle;
    this.repeat = s.repeat === 'one' && !s.shuffle ? 'one' : 'all';
    this.startAt = s.pos || 0;
    this.updated = s.updated || 0;
    return true;
  },
  restoreLocal() {
    try { return this.restore(JSON.parse(localStorage.getItem(STORE) || 'null')); } catch { return false; }
  },
  // 家裡那份比較新、這裡又沒在播：用家裡的
  async restoreHome() {
    try {
      const home = await vault.api('/api/state');
      crate.merge(home.data?.crate);
      const s = home.data?.player;
      if (s && (s.updated || 0) > this.updated && !this.playing && !this.touched) {
        this.restore(s);
        this.setLibrary([...this.tracks.values()]);
        this.mediaSession();
        this.emit('track');
      }
    } catch { /* 沒連上就算了 */ }
  },
};
crate.on((what) => { if (what !== 'merge') player.save(); });

// ---------- 事件 ----------
audio.addEventListener('ended', () => player.next(true));
audio.addEventListener('play', () => { player.emit('state'); if (navigator.mediaSession) navigator.mediaSession.playbackState = 'playing'; });
audio.addEventListener('pause', () => { player.emit('state'); if (navigator.mediaSession) navigator.mediaSession.playbackState = 'paused'; player.save(); });
audio.addEventListener('loadedmetadata', () => {
  if (player.startAt > 0) { try { audio.currentTime = player.startAt; } catch { /* 還不能跳 */ } player.startAt = 0; }
  player.positionState();
});
let lastSave = 0;
audio.addEventListener('timeupdate', () => {
  player.emit('time');
  if (!player.counted && player.current && audio.currentTime > Math.min(COUNT_SEC, (audio.duration || 60) / 2)) { player.counted = true; crate.played(player.current.id); }
  const now = Date.now();
  if (now - lastSave > 5000) {
    lastSave = now;
    try { localStorage.setItem(STORE, JSON.stringify(player.snapshot())); } catch { /* 空間滿 */ }
    player.positionState();
  }
});
// 載入失敗：多半是隧道換了網址或票過期。換新網址、新票，從原位置接著播；兩次都不行才說播不了
audio.addEventListener('error', async () => {
  if (!audio.src || !player.current) return;
  const pos = audio.currentTime || 0;
  const wasPlaying = player.wantPlay;
  if (player.retries >= 2) {
    player.emit('error');
    return;
  }
  player.retries++;
  const n = player.retries;
  await vault.refreshOrigin();
  vault.dropTicket();
  try { await vault.ensureTicket(0); } catch { player.emit('error'); return; }
  player.startAt = pos > 1 ? pos : player.startAt;
  audio.src = vault.media(`/m/music/${player.current.id}`);
  if (wasPlaying) audio.play().catch(() => {});
  player.retries = n;
});

if (navigator.mediaSession) {
  const ms = navigator.mediaSession;
  const set = (a, fn) => { try { ms.setActionHandler(a, fn); } catch { /* 不支援 */ } };
  set('play', () => { if (!player.playing) player.toggle(); });
  set('pause', () => { player.wantPlay = false; audio.pause(); });
  set('previoustrack', () => player.prev());
  set('nexttrack', () => player.next());
  set('seekto', (d) => { if (d.seekTime != null) player.seek(d.seekTime); });
  // 不設 seekbackward/seekforward：iOS 會把上一首／下一首換成快退快進
}

// ---------- 按鈕要跟實際狀態一致 ----------
// iOS 被打斷時不一定送 pause 事件：每秒看播放位置有沒有在走（緩衝中、拉進度條不算），回到畫面時再對一次
let lastPos = 0;
let movedAt = Date.now();
let shownPlaying = false;
listeners.add((what) => { if (what === 'state') shownPlaying = player.playing; });
function syncState() {
  const pos = audio.currentTime;
  if (audio.paused || audio.seeking || audio.readyState < 3 || pos !== lastPos) movedAt = Date.now();
  lastPos = pos;
  player.frozen = Date.now() - movedAt > 1800;
  if (player.playing === shownPlaying) return;
  player.emit('state');
  if (navigator.mediaSession) navigator.mediaSession.playbackState = shownPlaying ? 'playing' : 'paused';
}
setInterval(syncState, 600);
document.addEventListener('visibilitychange', () => { if (!document.hidden) { syncState(); player.emit('state'); } });
window.addEventListener('pageshow', () => { syncState(); player.emit('state'); });

// 播放中每 20 分鐘看一下票，剩不到 3 小時就換（背景也會跑，只是比較慢）
setInterval(() => { if (player.playing || document.visibilityState === 'visible') vault.ensureTicket(3 * 3600e3).catch(() => {}); }, 20 * 60e3);
