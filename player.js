// 音樂播放引擎：整個門面唯一的 <audio>（cairn/PLAN.md D2）。
// 背景播放的重點：
// - ended 事件裡「立刻」換 src 並 play()，中間不能等任何網路請求（鎖定畫面沒有使用者手勢）。
//   所以播放順序、每首的網址、媒體票都事先備好；票剩不到 1 小時就在背景先換。
// - 下一首先整首抓好放著（ahead）：換歌不用等，隧道剛好斷線歌也不會停。這台放不放得了，要先在畫面亮著時證明過。
// - 不用 Web Audio 播音樂；Media Session 給鎖定畫面與控制中心按鈕。
// 播放規則（照一般播放軟體）：
// - 從哪張唱片點的，就照那張往下播（from＝來源）；自己插播的排在它前面。
// - 播放模式一顆鍵輪流切：順序循環 → 單曲循環 → 隨機循環。換一張唱片時單曲循環自動解除。
// - 隨機循環整輪播完再打亂一次；播超過 3 秒按上一首回到開頭。
import { vault } from './vault.js?v=2612230933';
import { crate, variety, freshStart, radio } from './crate.js?v=2612230933';
import { mender } from './mend.js?v=2612230933';

const STORE = 'mypocket.player';
const AHEAD = 75; // 剩這麼多秒就開始抓下一首
const LONG = 600; // 超過十分鐘的合輯太大（有一首 201 MB），不整首放進記憶體，照舊邊播邊抓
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
    mend.reset();
    this.counted = false;
    this.startAt = at;
    const old = held;
    held = canAhead() && ahead.id === t.id ? ahead.url : '';
    if (held) ahead = {}; else dropAhead(); // 抓的不是這首就丟掉
    audio.src = held || vault.media(`/m/music/${t.id}`);
    if (old) URL.revokeObjectURL(old);
    this.wantPlay = !!autoplay;
    if (autoplay) {
      this.touched = true;
      audio.play()?.catch((e) => { if (e.name === 'NotAllowedError') this.emit('blocked'); });
    }
    this.mediaSession();
    this.save();
    this.emit('track');
    // 票快到期就在背景先換好，下一首不用等
    vault.ensureTicket(3600e3).catch(() => {});
  },

  toggle() {
    if (!this.current) return;
    if (audio.error && this.wantPlay && !audio.paused) { this.wantPlay = false; audio.pause(); return; } // 正在等家裡接上：按下去是「先不要播」
    if (!audio.src || audio.error) { this.load(true, this.startAt); return; }
    if (this.frozen) { this.frozen = false; audio.pause(); } // 卡住的要先停再播才會重新出聲
    if (audio.paused) {
      this.wantPlay = true;
      this.touched = true;
      audio.play()?.catch((e) => { if (e.name === 'NotAllowedError') this.emit('blocked'); });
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

  // 這首播完會接哪一首。隨機播到最後一首時要重新洗牌，還不知道
  get upcoming() {
    if (this.repeat === 'one' || this.queue.length < 2) return null;
    return this.queue[this.idx + 1] || (this.shuffle || this.from.loose ? null : this.queue[0]);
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
    ] : [{ src: new URL('icons/apple-touch-icon.png?v=4', location.href).href, sizes: '180x180', type: 'image/png' }];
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
      crate.merge(home.data?.crate); // 家裡有、這台沒有的先收下來再存，才不會蓋掉
      const mine = crate.snapshot();
      await vault.api('/api/state', { method: 'PUT', body: { ...(home.data || {}), player: this.snapshot(), crate: mine } });
      crate.kept(mine.updated);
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
      const home = await vault.sure('/api/state');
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
  if (audio.currentTime > 3) {
    if (held && !blobOk) judge('1');
    if (audio.duration - audio.currentTime < AHEAD) fetchAhead();
  }
  const now = Date.now();
  if (now - lastSave > 5000) {
    lastSave = now;
    try { localStorage.setItem(STORE, JSON.stringify(player.snapshot())); } catch { /* 空間滿 */ }
    player.positionState();
  }
});
// 先抓好的那份這台放不了：當場改成邊播邊抓，以後也不再試
audio.addEventListener('error', (e) => {
  if (!held || !player.current) return;
  e.stopImmediatePropagation();
  judge('0');
  URL.revokeObjectURL(held);
  held = '';
  if (audio.currentTime > 1) player.startAt = audio.currentTime;
  audio.src = vault.media(`/m/music/${player.current.id}`);
  if (player.wantPlay) audio.play()?.catch(() => {});
});
// 斷線、換網址、票過期：自己接回來，從原位置接著播
const mend = mender(audio, {
  path: () => (player.current ? `/m/music/${player.current.id}` : ''),
  at: (sec) => { player.startAt = sec; },
  want: () => player.wantPlay,
  fail: () => player.emit('error'),
});

// 下一首整首先抓在記憶體裡。抓到一半斷線就等接上再抓；換了別首就丟掉
let ahead = {}; // { id, url, ctl }
let aheadAt = 0; // 剛才沒抓到：這個時間以前不要再要
let held = '';  // 正在播的這首若是先抓好的，換歌時要還記憶體
// 不是每個瀏覽器都放得了記憶體裡的歌（電腦上的 Safari 引擎就不行）。鎖著螢幕時出錯，歌可能就停了，
// 所以第一次只在畫面亮著的時候試，成功過（'1'）鎖定時才用；不行（'0'）就不再抓
const BLOB = 'mypocket.ahead';
let blobOk = localStorage.getItem(BLOB) || '';
const canAhead = () => blobOk === '1' || (!blobOk && !document.hidden);
function judge(v) { blobOk = v; try { localStorage.setItem(BLOB, v); } catch { /* 空間滿 */ } }
function dropAhead() {
  ahead.ctl?.abort();
  if (ahead.url) URL.revokeObjectURL(ahead.url);
  ahead = {};
}
async function fetchAhead() {
  const id = player.upcoming;
  if (ahead.id === id || Date.now() < aheadAt || !canAhead()) return;
  dropAhead();
  if (!id || player.tracks.get(id)?.duration > LONG) return;
  const me = ahead = { id, url: '', ctl: new AbortController() };
  try {
    await vault.ensureTicket(60e3);
    const r = await fetch(vault.media(`/m/music/${id}`), { cache: 'no-store', signal: me.ctl.signal });
    if (!r.ok) throw new Error(`${r.status}`);
    const b = await r.blob();
    if (ahead === me) me.url = URL.createObjectURL(b);
  } catch {
    if (ahead !== me) return; // 換了別首，自己取消的
    await vault.settle();
    aheadAt = Date.now() + 4000;
    if (ahead === me) ahead = {}; // 等一下再抓
  }
}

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
