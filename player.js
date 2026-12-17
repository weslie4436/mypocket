// 音樂播放引擎：整個門面唯一的 <audio>（cairn/PLAN.md D2）。
// 背景播放的重點：
// - ended 事件裡「立刻」換 src 並 play()，中間不能等任何網路請求（鎖定畫面沒有使用者手勢）。
//   所以播放順序、每首的網址、媒體票都事先備好；票剩不到 1 小時就在背景先換。
// - 不用 Web Audio 播音樂；Media Session 給鎖定畫面與控制中心按鈕。
// 播放規則：播放模式一顆鍵輪流切（順序循環→單曲循環→隨機循環）；隨機＝打亂一次；播超過 3 秒按上一首回到開頭。
// 分類一顆鍵（A 全部／J／K／L 背景樂）：正在播的不中斷，下一首起換成那一類。
import { vault } from './vault.js?v=2612180030';

const STORE = 'mypocket.player';
const REPEATS = ['all', 'one'];
export const GROUPS = ['A', 'J', 'K', 'L'];
const audio = document.getElementById('audio');
const listeners = new Set();

function shuffled(ids, first) {
  const a = ids.filter((x) => x !== first);
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return first ? [first, ...a] : a;
}

export const player = {
  audio,
  tracks: new Map(), // id → 曲目
  base: [], // 使用者點的那份清單（原順序）
  queue: [], // 實際播放順序（隨機時是打亂後的）
  idx: -1,
  shuffle: false,
  repeat: 'all',
  group: 'A',
  startAt: 0, // 還原進度用：下次載入時跳到這裡
  retries: 0,
  wantPlay: false, // 使用者想不想讓它播（出錯重接時用）
  updated: 0,
  frozen: false, // 瀏覽器說在播、聲音其實停著（來電、別的 App 搶走聲音）

  get current() { return this.tracks.get(this.queue[this.idx]) || null; },
  get mode() { return this.shuffle ? 'shuffle' : this.repeat === 'one' ? 'one' : 'all'; },
  get playing() { return !audio.paused && !audio.ended && !this.frozen; },

  on(fn) { listeners.add(fn); return () => listeners.delete(fn); },
  emit(what) { listeners.forEach((fn) => { try { fn(what); } catch (e) { console.error(e); } }); },

  setLibrary(list) {
    this.tracks = new Map(list.map((t) => [t.id, t]));
    // 曲庫變了：清單裡已經不存在的歌拿掉
    const keep = (ids) => ids.filter((id) => this.tracks.has(id));
    const cur = this.queue[this.idx];
    this.base = keep(this.base);
    this.queue = keep(this.queue);
    this.idx = cur ? this.queue.indexOf(cur) : -1;
    this.emit('library');
  },

  // 點一首歌：ids＝目前看到的那份清單
  playList(ids, startId, group = 'A') { // group：清單是哪一類篩出來的
    if (!ids.length) return;
    const first = startId || (this.shuffle ? ids[Math.floor(Math.random() * ids.length)] : ids[0]);
    this.group = group;
    this.base = ids.slice();
    this.queue = this.shuffle ? shuffled(ids, first) : ids.slice();
    this.idx = Math.max(0, this.queue.indexOf(first));
    this.startAt = 0;
    this.load(true);
  },

  // 換 src。同步完成，不等網路（ended 裡也會叫）
  load(autoplay) {
    const t = this.current;
    if (!t) return;
    this.retries = 0;
    audio.src = vault.media(`/m/music/${t.id}`);
    if (this.startAt > 0) {
      const at = this.startAt;
      audio.addEventListener('loadedmetadata', () => { try { audio.currentTime = at; } catch { /* 還不能跳 */ } }, { once: true });
      this.startAt = 0;
    }
    this.wantPlay = !!autoplay;
    if (autoplay) {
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
    if (!audio.src || audio.error) { this.load(true); return; }
    if (this.frozen) { this.frozen = false; audio.pause(); } // 卡住的要先停再播才會重新出聲
    if (audio.paused) {
      this.wantPlay = true;
      const p = audio.play();
      if (p) p.catch((e) => { if (e.name !== 'AbortError') this.emit('blocked'); });
    } else { this.wantPlay = false; audio.pause(); }
  },

  next(auto = false) {
    if (!this.queue.length) return;
    if (auto && this.repeat === 'one') {
      audio.currentTime = 0;
      audio.play().catch(() => {});
      return;
    }
    let i = this.idx + 1;
    // 切分類時還在播的那首不屬於新分類：播完就拿掉，繞回來才不會又聽到
    if (this.base.length && !this.base.includes(this.queue[this.idx])) { this.queue.splice(this.idx, 1); i = this.idx; }
    this.idx = i >= this.queue.length ? 0 : i;
    this.load(true);
  },

  prev() {
    if (!this.queue.length) return;
    if (audio.currentTime > 3) { audio.currentTime = 0; return; }
    this.idx = (this.idx - 1 + this.queue.length) % this.queue.length;
    this.load(true);
  },

  seek(sec) {
    if (!isFinite(audio.duration)) return;
    audio.currentTime = Math.max(0, Math.min(audio.duration - 0.25, sec));
  },

  // 照目前的 base 與隨機與否重排，正在播的那首留著當起點
  rebuild() {
    const cur = this.queue[this.idx];
    if (this.base.length) {
      if (this.shuffle) this.queue = shuffled(this.base, cur);
      else this.queue = !cur || this.base.includes(cur) ? this.base.slice() : [cur, ...this.base];
      this.idx = cur ? this.queue.indexOf(cur) : 0;
    }
    this.save();
    this.emit('state');
  },
  setShuffle(on) { this.shuffle = on; if (on) this.repeat = 'all'; this.rebuild(); },
  cycleMode() {
    const next = { all: 'one', one: 'shuffle', shuffle: 'all' }[this.mode];
    this.repeat = next === 'one' ? 'one' : 'all';
    if (this.shuffle !== (next === 'shuffle')) this.setShuffle(next === 'shuffle');
    else { this.save(); this.emit('state'); }
  },
  // 回傳這一類有幾首；沒有歌就不切
  setGroup(g) {
    const ids = [...this.tracks.values()].filter((t) => g === 'A' || t.group === g).map((t) => t.id);
    if (!ids.length) return 0;
    this.group = g;
    if (this.current) { this.base = ids; this.rebuild(); }
    else { this.save(); this.emit('state'); } // 還沒播過：只記分類，不要憑空冒出一首
    return ids.length;
  },

  mediaSession() {
    const ms = navigator.mediaSession;
    const t = this.current;
    if (!ms || !t || typeof MediaMetadata === 'undefined') return;
    const art = t.coverId ? [
      { src: vault.cover(t.coverId, 512), sizes: '512x512', type: 'image/jpeg' },
      { src: vault.cover(t.coverId, 256), sizes: '256x256', type: 'image/jpeg' },
    ] : [{ src: new URL('holo/music-a.png', location.href).href, sizes: '256x256', type: 'image/png' }];
    ms.metadata = new MediaMetadata({ title: t.title, artist: t.artist, album: t.album, artwork: art });
  },

  positionState() {
    const ms = navigator.mediaSession;
    if (!ms || !ms.setPositionState || !isFinite(audio.duration) || !audio.duration) return;
    try { ms.setPositionState({ duration: audio.duration, position: Math.min(audio.currentTime, audio.duration), playbackRate: audio.playbackRate || 1 }); } catch { /* 有些瀏覽器不收 */ }
  },

  snapshot() {
    return { base: this.base, queue: this.queue, idx: this.idx, shuffle: this.shuffle, repeat: this.repeat, group: this.group,
      pos: Math.floor(audio.currentTime || 0), updated: this.updated };
  },
  save() {
    this.updated = Date.now();
    try { localStorage.setItem(STORE, JSON.stringify(this.snapshot())); } catch { /* 空間滿 */ }
    clearTimeout(this._homeTimer);
    this._homeTimer = setTimeout(() => this.saveHome(), 8000);
  },
  // 小狀態同步一份回家（D6）：換裝置、Safari 清掉儲存都接得回來
  async saveHome() {
    if (!vault.key || !vault.online) return;
    try {
      const home = await vault.api('/api/state');
      const data = { ...(home.data || {}), player: this.snapshot() };
      await vault.api('/api/state', { method: 'PUT', body: data });
    } catch { /* 下次再存 */ }
  },
  restore(s) {
    if (!s || !Array.isArray(s.queue)) return false;
    this.base = s.base || s.queue;
    this.queue = s.queue;
    this.idx = typeof s.idx === 'number' ? s.idx : -1;
    this.shuffle = !!s.shuffle;
    this.repeat = REPEATS.includes(s.repeat) && !s.shuffle ? s.repeat : 'all';
    this.group = GROUPS.includes(s.group) ? s.group : 'A';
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
      const s = home.data && home.data.player;
      if (s && (s.updated || 0) > this.updated && !this.playing) {
        this.restore(s);
        this.setLibrary([...this.tracks.values()]);
        this.mediaSession();
        this.emit('track');
      }
    } catch { /* 沒連上就算了 */ }
  },
};

// ---------- 事件 ----------
audio.addEventListener('ended', () => player.next(true));
audio.addEventListener('play', () => { player.emit('state'); if (navigator.mediaSession) navigator.mediaSession.playbackState = 'playing'; });
audio.addEventListener('pause', () => { player.emit('state'); if (navigator.mediaSession) navigator.mediaSession.playbackState = 'paused'; player.save(); });
audio.addEventListener('loadedmetadata', () => player.positionState());
let lastSave = 0;
audio.addEventListener('timeupdate', () => {
  player.emit('time');
  const now = Date.now();
  if (now - lastSave > 5000) {
    lastSave = now;
    try { localStorage.setItem(STORE, JSON.stringify(player.snapshot())); } catch { /* 空間滿 */ }
    player.positionState();
  }
});
// 載入失敗：多半是隧道換了網址或票過期。換新網址、新票，從原位置接著播；兩次都不行就跳下一首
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
  audio.src = vault.media(`/m/music/${player.current.id}`);
  if (pos > 1) audio.addEventListener('loadedmetadata', () => { audio.currentTime = pos; }, { once: true });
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
