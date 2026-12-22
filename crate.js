// 唱片架：把曲庫整理成「一張一張的唱片」，並決定順序、隨機、接下來播什麼。
// - 唱片＝專輯、單曲、自己的歌單，加上自動整理的幾張（隨機聽、最近加入、常聽、喜歡的歌、背景樂）。
// - 架上的順序照「最近放過 → 最近加入」，不照檔名：不然排第一的永遠是同一首。
// - 喜歡、歌單、聽過幾次、最近放過哪張：先記在這台，再跟播放位置一起存回家（player.js 的 saveHome）。
import { library } from './library.js?v=2612222358';

const STORE = 'mypocket.crate';
const SEEN = 'mypocket.seen'; // 第一次看到這首歌的時間（家裡沒給加入時間時用）
const SINGLE = '單曲';        // MyCatch 把單曲的專輯欄寫成「單曲」
const BGM = 'L';              // 家裡分類表裡的「作業用背景樂」：不混進隨機聽
const NEW_MAX = 40, TOP_MAX = 40, RECENT_MAX = 60;

const read = (k, d) => { try { return JSON.parse(localStorage.getItem(k) || 'null') || d; } catch { return d; } };
const write = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* 空間滿 */ } };
const blank = () => ({ likes: [], lists: [], recents: [], plays: {}, updated: 0 });

let doc = { ...blank(), ...read(STORE, {}) };
let seen = read(SEEN, null);
const listeners = new Set();
const coll = new Intl.Collator('zh-Hant-TW');

let byId = new Map();
let cache = null; // 整理好的唱片（曲庫、喜歡、歌單有變才重做）

const all = () => library.music?.tracks || [];
const track = (id) => byId.get(id);
const emit = (what) => listeners.forEach((fn) => { try { fn(what); } catch (e) { console.error(e); } });
function save() { doc.updated = Date.now(); write(STORE, doc); }

// 每天換一次的固定亂序：沒有加入時間可比時用，免得又照檔名排
const dayKey = () => Math.floor((Date.now() + 8 * 3600e3) / 86400e3);
function hash(s) { let h = 2166136261; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return h >>> 0; }
const daily = (id) => hash(`${dayKey()}:${id}`);

export const addedOf = (t) => t.added || seen?.[t.id] || 0;
const byAdded = (a, b) => addedOf(b) - addedOf(a) || daily(a.id) - daily(b.id);
const byNo = (a, b) => (a.trackNo || 999) - (b.trackNo || 999) || coll.compare(a.title, b.title);

export function shuffled(arr) {
  const a = arr.slice();
  for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
  return a;
}

// 隨機但不擠在一起：每一步從還有歌的「疊」裡抽一首（同歌手或同專輯算一疊，疊大機會大，但只算平方根），
// 避開剛播過的三疊，也就不會連續三首同一個人。
export function variety(ids, first) {
  const piles = new Map();
  for (const id of shuffled(ids)) {
    if (id === first) continue;
    const t = track(id);
    const k = t ? t.artist || t.album : '';
    if (!piles.has(k)) piles.set(k, []);
    piles.get(k).push(id);
  }
  const out = first ? [first] : [];
  const last = first ? [track(first)?.artist || ''] : [];
  let left = ids.length - (first && ids.includes(first) ? 1 : 0);
  while (left > 0) {
    let pool = [...piles.entries()].filter(([k, a]) => a.length && !last.includes(k));
    if (!pool.length) pool = [...piles.entries()].filter(([, a]) => a.length);
    if (!pool.length) break;
    let sum = 0;
    for (const [, a] of pool) sum += Math.sqrt(a.length);
    let r = Math.random() * sum;
    let pick = pool[pool.length - 1];
    for (const p of pool) { r -= Math.sqrt(p[1].length); if (r <= 0) { pick = p; break; } }
    out.push(pick[1].pop());
    last.push(pick[0]);
    if (last.length > Math.min(3, piles.size - 1)) last.shift();
    left--;
  }
  return out;
}
// 隨機播放的第一首：避開最近聽過的，才不會每次開頭都是同幾首
export function freshStart(ids) {
  if (ids.length < 4) return ids[Math.floor(Math.random() * ids.length)];
  const old = shuffled(ids).sort((a, b) => (doc.plays[a]?.[1] || 0) - (doc.plays[b]?.[1] || 0));
  const half = old.slice(0, Math.ceil(old.length / 2));
  return half[Math.floor(Math.random() * half.length)];
}
// 單曲、搜尋到的歌：播完接相近的（同一類先排，全部播完才換別的），不會一首歌一直繞
export function radio(id) {
  const t = track(id);
  if (!t) return [id];
  const same = [], rest = [];
  for (const x of all()) if (x.id !== id) (x.group === t.group ? same : rest).push(x.id);
  return [...variety([id, ...same], id), ...variety(rest)];
}

const isAlbum = (t, n) => t.album && t.album !== SINGLE && (n.get(t.album) || 0) > 1;

function build() {
  const T = all();
  byId = new Map(T.map((t) => [t.id, t]));
  const n = new Map();
  for (const t of T) n.set(t.album, (n.get(t.album) || 0) + 1);
  const albums = new Map();
  const recs = [];
  for (const t of T) {
    if (isAlbum(t, n)) { if (!albums.has(t.album)) albums.set(t.album, []); albums.get(t.album).push(t); }
    else recs.push({ key: `song:${t.id}`, kind: 'song', title: t.title, sub: t.artist, ids: [t.id], covers: [t.coverId], added: addedOf(t), tie: daily(t.id) });
  }
  for (const [name, ts] of albums) {
    ts.sort(byNo);
    const artists = new Set(ts.map((t) => t.artist));
    recs.push({ key: `album:${name}`, kind: 'album', title: name, sub: artists.size > 1 ? '合輯' : ts[0].artist, ids: ts.map((t) => t.id),
      covers: artists.size > 3 ? ts.slice(0, 4).map((t) => t.coverId) : [ts[0].coverId], added: Math.max(...ts.map(addedOf)), tie: daily(name) });
  }
  for (const l of doc.lists) {
    const ids = l.ids.filter((id) => byId.has(id));
    recs.push({ key: `list:${l.id}`, kind: 'list', title: l.name, sub: '我的歌單', ids, covers: ids.slice(0, 4).map((id) => track(id).coverId), added: l.at || 0, tie: 0 });
  }
  const order = new Map(doc.recents.map((r, i) => [r.key, i]));
  recs.sort((a, b) => (order.get(a.key) ?? 1e6) - (order.get(b.key) ?? 1e6) || b.added - a.added || a.tie - b.tie);

  // 自動整理的幾張固定站在架子的左邊（牆是繞圈的：往左翻第一張一定是「隨機聽」）
  const songs = T.filter((t) => t.group !== BGM);
  const four = (ts) => ts.slice(0, 4).map((t) => t.coverId);
  const likes = doc.likes.filter((id) => byId.has(id));
  const top = Object.entries(doc.plays).filter(([id, p]) => p[0] >= 2 && byId.has(id)).sort((a, b) => b[1][0] - a[1][0] || b[1][1] - a[1][1]).slice(0, TOP_MAX).map(([id]) => id);
  const bgm = T.filter((t) => t.group === BGM);
  const mixes = [];
  if (bgm.length) mixes.push({ key: 'mix:bgm', kind: 'mix', icon: 'moon', title: '背景樂', sub: '做事的時候放', ids: bgm.map((t) => t.id), covers: four(bgm.slice().sort((a, b) => daily(a.album) - daily(b.album) || daily(a.id) - daily(b.id))), loose: true });
  if (top.length >= 5) mixes.push({ key: 'mix:top', kind: 'mix', icon: 'flame', title: '常聽', sub: '最近最常放的', ids: top, covers: four(top.map(track)) });
  if (likes.length) mixes.push({ key: 'mix:liked', kind: 'mix', icon: 'heart', title: '喜歡的歌', sub: '按過愛心的', ids: likes, covers: four(likes.map(track)) });
  if (songs.length) {
    const fresh = songs.slice().sort(byAdded).slice(0, NEW_MAX);
    mixes.push({ key: 'mix:new', kind: 'mix', icon: 'spark', title: '最近加入', sub: '剛放進家裡的', ids: fresh.map((t) => t.id), covers: four(fresh) });
    mixes.push({ key: 'mix:all', kind: 'mix', icon: 'shuffle', title: '隨機聽', sub: '每次都不一樣', ids: songs.map((t) => t.id), covers: four(songs.slice().sort((a, b) => daily(a.id) - daily(b.id))), loose: true });
  }
  cache = { list: [...recs, ...mixes], map: null };
  cache.map = new Map(cache.list.map((r) => [r.key, r]));
  return cache;
}

export const crate = {
  hold: false, // 自我檢查時不記「放過、聽過」
  on(fn) { listeners.add(fn); return () => listeners.delete(fn); },
  track,
  all,
  // 曲庫更新：記下沒看過的歌是什麼時候出現的
  refresh() {
    const now = Date.now();
    const first = !seen;
    seen = seen || {};
    let dirty = first;
    for (const t of all()) if (!(t.id in seen)) { seen[t.id] = first ? 0 : now; dirty = true; }
    if (dirty && all().length) write(SEEN, seen);
    if (first && !all().length) seen = null;
    cache = null;
    build();
  },
  records() { return (cache || build()).list; },
  record(key) { return (cache || build()).map.get(key) || null; },
  // 這首歌在架上的哪一張
  keyOf(id) {
    const t = track(id);
    if (!t) return '';
    return this.record(`song:${id}`) ? `song:${id}` : `album:${t.album}`;
  },
  // 打開這張會照什麼順序播（畫面列出來的就是等一下會播的）
  plan(rec) {
    if (rec.kind === 'song') return radio(rec.ids[0]);
    if (rec.loose) return variety(rec.ids, freshStart(rec.ids));
    return rec.ids.slice();
  },
  songs(sort) {
    const T = all().slice();
    if (sort === 'artist') return T.sort((a, b) => coll.compare(a.artist, b.artist) || coll.compare(a.album, b.album) || byNo(a, b));
    if (sort === 'title') return T.sort((a, b) => coll.compare(a.title, b.title));
    if (sort === 'top') return T.sort((a, b) => (doc.plays[b.id]?.[0] || 0) - (doc.plays[a.id]?.[0] || 0) || (doc.plays[b.id]?.[1] || 0) - (doc.plays[a.id]?.[1] || 0) || byAdded(a, b));
    return T.sort(byAdded);
  },
  search(q) {
    const s = q.trim().toLowerCase();
    if (!s) return [];
    const score = (t) => { const a = t.title.toLowerCase(), b = t.artist.toLowerCase(); return a.startsWith(s) ? 0 : a.includes(s) ? 1 : b.includes(s) ? 2 : t.album.toLowerCase().includes(s) ? 3 : 9; };
    return all().map((t) => [score(t), t]).filter(([k]) => k < 9).sort((a, b) => a[0] - b[0] || byAdded(a[1], b[1])).map(([, t]) => t);
  },
  recentTracks(max = 20) {
    return Object.entries(doc.plays).filter(([id]) => byId.has(id)).sort((a, b) => b[1][1] - a[1][1]).slice(0, max).map(([id]) => track(id));
  },

  // 放過這張：下次它排在架子最前面（自動整理的那幾張位置固定）
  touch(key) {
    if (this.hold || !key || key === doc.recents[0]?.key) return;
    doc.recents = [{ key, at: Date.now() }, ...doc.recents.filter((r) => r.key !== key)].slice(0, RECENT_MAX);
    cache = null;
    save();
    emit('recents');
  },
  get lastKey() { return doc.recents[0]?.key || ''; },
  played(id) { if (this.hold) return; const p = doc.plays[id] || [0, 0]; doc.plays[id] = [p[0] + 1, Date.now()]; cache = null; save(); emit('plays'); },

  liked: (id) => doc.likes.includes(id),
  like(id) {
    const on = !doc.likes.includes(id);
    doc.likes = on ? [id, ...doc.likes] : doc.likes.filter((x) => x !== id);
    cache = null; save(); emit('likes');
    return on;
  },
  get lists() { return doc.lists; },
  newList(name, ids = []) {
    const l = { id: Date.now().toString(36), name: name.trim().slice(0, 40) || '新歌單', ids: ids.slice(), at: Date.now() };
    doc.lists = [l, ...doc.lists]; cache = null; save(); emit('lists');
    return l;
  },
  addTo(listId, id) {
    const l = doc.lists.find((x) => x.id === listId);
    if (!l || l.ids.includes(id)) return false;
    l.ids.push(id); cache = null; save(); emit('lists');
    return true;
  },
  dropFrom(listId, id) {
    const l = doc.lists.find((x) => x.id === listId);
    if (!l) return;
    l.ids = l.ids.filter((x) => x !== id); cache = null; save(); emit('lists');
  },
  renameList(listId, name) {
    const l = doc.lists.find((x) => x.id === listId);
    if (!l || !name.trim()) return;
    l.name = name.trim().slice(0, 40); cache = null; save(); emit('lists');
  },
  dropList(listId) {
    doc.lists = doc.lists.filter((x) => x.id !== listId);
    doc.recents = doc.recents.filter((r) => r.key !== `list:${listId}`);
    cache = null; save(); emit('lists');
  },

  snapshot: () => { const { base, ...mine } = doc; return mine; },
  // 和家裡那份對一次：打開時、每次存回家之前。base＝上次兩邊一樣的時候。
  // 家裡從那時起沒變＝用這台的；這台沒動過＝用家裡的；兩邊都動過（換手機、清掉資料、打開時剛好斷線）＝合起來，喜歡和歌單才不會被蓋掉。
  merge(home) {
    if (!home || !Array.isArray(home.likes) || home.updated === doc.base) return;
    const theirs = { ...blank(), ...home }, mine = doc;
    const both = (a, b, key) => [...a, ...b.filter((x) => !a.some((y) => key(y) === key(x)))];
    doc = mine.updated === (mine.base || 0) ? theirs : { ...mine,
      likes: both(mine.likes, theirs.likes, (x) => x),
      lists: both(mine.lists.map((l) => ({ ...l, ids: both(l.ids, theirs.lists.find((x) => x.id === l.id)?.ids || [], (x) => x) })), theirs.lists, (l) => l.id),
      recents: both(mine.recents, theirs.recents, (r) => r.key).sort((a, b) => b.at - a.at).slice(0, RECENT_MAX) };
    doc.plays = { ...theirs.plays };
    for (const [id, p] of Object.entries(mine.plays)) if (!(doc.plays[id]?.[0] >= p[0])) doc.plays[id] = p; // 聽過次數兩邊取多的
    doc.base = theirs.updated;
    write(STORE, doc);
    cache = null;
    emit('merge');
  },
  kept(at) { doc.base = at; write(STORE, doc); }, // 存回家了：從這個時間起兩邊一樣
};
