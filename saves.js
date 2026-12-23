// 遊戲存檔：先存在這台（IndexedDB），再傳回家裡。離開遊戲不用等傳完，離線玩的也不會掉，下次連上就補傳。
//   sram   遊戲裡自己存的檔。以家裡為準；兩邊都變過就要問人，不自己決定
//   auto   離開、切到別的 App 時自動記住的畫面（整台機器當下的樣子＋一張縮圖）
//   prev   被蓋掉之前的 auto：重新開始、讀了別格、家裡有更新的存檔時留一手
//   s1 s2  手動讀取點
//   state  舊版只有一格的即時存檔，只讀不寫
import { vault } from './vault.js?v=2612230933';

const memory = new Map(); // 無痕模式之類不給存的時候，至少這次玩的時候還在
let opening;
const open = () => (opening ??= new Promise((ok, no) => {
  const r = indexedDB.open('mypocket-gba', 1);
  r.onupgradeneeded = () => r.result.createObjectStore('rec');
  r.onsuccess = () => ok(r.result);
  r.onerror = () => no(r.error);
  setTimeout(() => no(new Error('資料庫沒有回應')), 3000); // Safari 偶爾會卡在開資料庫：不等它，這次先記在記憶體
}));
async function run(mode, fn) {
  const t = (await open()).transaction('rec', mode), r = fn(t.objectStore('rec'));
  return new Promise((ok, no) => {
    // 別的頁面凍住時可能握著資料庫不放：不能永遠等下去
    const late = setTimeout(() => no(Object.assign(new Error('手機裡的存檔沒有回應'), { late: true })), 5000);
    t.oncomplete = () => { clearTimeout(late); ok(r.result); };
    t.onerror = t.onabort = () => { clearTimeout(late); no(t.error); };
  });
}
export async function sha1(buf) {
  const h = await crypto.subtle.digest('SHA-1', buf);
  return [...new Uint8Array(h)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

// ---------- 畫面打包成一塊：'PKT1'＋檔頭長度＋檔頭（JSON）＋機器狀態（gzip）＋縮圖（jpeg） ----------
export const canZip = typeof CompressionStream === 'function';
const through = async (u8, s) => new Uint8Array(await new Response(new Blob([u8]).stream().pipeThrough(s)).arrayBuffer());
export const zip = (u8) => (canZip ? through(u8, new CompressionStream('gzip')) : u8);
export const stateOf = (rec) => (rec.gz ? through(rec.state, new DecompressionStream('gzip')) : rec.state);
function pack(rec) {
  const head = new TextEncoder().encode(JSON.stringify({ gz: rec.gz, time: rec.time, rom: rec.rom, sram: rec.sram, n: rec.state.length }));
  const shot = rec.shot || new Uint8Array(0), out = new Uint8Array(8 + head.length + rec.state.length + shot.length);
  out.set([80, 75, 84, 49]);
  new DataView(out.buffer).setUint32(4, head.length);
  out.set(head, 8);
  out.set(rec.state, 8 + head.length);
  out.set(shot, 8 + head.length + rec.state.length);
  return out;
}
function unpack(u8, srv) {
  if (u8[0] !== 80 || u8[1] !== 75 || u8[2] !== 84 || u8[3] !== 49) return { state: u8, gz: false, shot: null, time: srv, rom: '', sram: '', srv, pending: false }; // 舊版：就是狀態本身
  const n = new DataView(u8.buffer, u8.byteOffset).getUint32(4), h = JSON.parse(new TextDecoder().decode(u8.subarray(8, 8 + n))), at = 8 + n;
  const shot = u8.slice(at + h.n);
  return { state: u8.slice(at, at + h.n), gz: h.gz, shot: shot.length ? shot : null, time: h.time, rom: h.rom, sram: h.sram, srv, pending: false };
}

const listeners = new Set();
const due = (r) => r?.pending && (!r.old || saves.wide);
export const saves = {
  wide: false, // 家裡的程式認不認得 auto／prev／s1／s2：遊戲清單有帶 saves 就是認得。不認得就先留在這台
  onChange(fn) { listeners.add(fn); return () => listeners.delete(fn); },
  async get(id, kind) {
    const k = `${id}/${kind}`;
    if (memory.has(k)) return memory.get(k);
    try { return (await run('readonly', (s) => s.get(k))) || null; } catch (e) { if (e.late) throw e; return null; } // 讀不到不能當成沒有：會拿舊存檔蓋掉新的
  },
  async put(id, kind, rec) {
    const k = `${id}/${kind}`;
    try { await run('readwrite', (s) => s.put(rec, k)); memory.delete(k); } catch { memory.set(k, rec); }
    listeners.forEach((fn) => fn(id, kind));
  },
  // 讀出來改一改再放回去，中間不讓別人插進來（傳到一半遊戲剛好又存了一次，才不會被舊的蓋掉）
  async update(id, kind, fn) {
    const k = `${id}/${kind}`;
    if (memory.has(k)) { memory.set(k, fn(memory.get(k))); return; }
    try { await run('readwrite', (s) => { const q = s.get(k); q.onsuccess = () => { if (q.result) s.put(fn(q.result), k); }; return q; }); } catch { /* 下次再記 */ }
    listeners.forEach((f) => f(id, kind));
  },

  // 向家裡拿一份：沒有就回 null，連不到就丟出錯誤
  async home(id, kind) {
    const res = await vault.api(`/api/games/${id}/save?kind=${kind}`, { raw: true });
    if (res.status === 404 || res.status === 400) return null; // 400＝家裡的程式還是舊的，不認得這一種
    if (!res.ok) throw new Error(`讀存檔失敗（${res.status}）`);
    const u8 = new Uint8Array(await res.arrayBuffer()), time = +res.headers.get('X-Save-Time') || 0;
    return kind === 'sram' ? { data: u8, sha: await sha1(u8), time } : unpack(u8, time);
  },

  // 傳一份回家。回傳 {ok} 或 {conflict: 家裡那份的時間} 或 {ok: false}。
  // 畫面（auto、s1、s2）不問人：誰後存的就留誰，別台比較新就不蓋過去
  async push(id, kind, { force = false } = {}) {
    const rec = await this.get(id, kind);
    if (!rec?.pending) return { ok: true };
    const sram = kind === 'sram';
    let res, j;
    const put = async (over) => {
      res = await vault.api(`/api/games/${id}/save?kind=${kind}`, {
        method: 'PUT', body: sram ? rec.data : pack(rec), raw: true,
        headers: { 'X-Save-Time': String(rec.time || Date.now()), 'X-Base-Time': String((sram ? rec.base : rec.srv) || 0), ...(over ? { 'X-Force': '1' } : {}) } });
      j = await res.json().catch(() => ({}));
    };
    try {
      await put(force || kind === 'prev');
      if (!sram && res.status === 409 && !(j.homeTime > rec.time)) await put(true);
    } catch { return { ok: false }; }
    const mark = (always, now = {}) => this.update(id, kind, (cur) => ({ ...cur, ...always, ...((sram ? cur.sha === rec.sha : cur.time === rec.time) ? now : {}) })); // 傳的時候可能又變了：變過的還是算沒傳
    if (res.status === 409 && !sram) { await mark({}, { pending: false }); return { ok: true }; }
    if (res.status === 409) { await mark({ conflict: j.homeTime || 1 }); return { ok: false, conflict: j.homeTime || 1 }; }
    if (res.status === 400 && !sram) { await mark({}, { old: true }); return { ok: false }; }
    if (!res.ok) return { ok: false };
    await mark(sram ? { base: j.time, conflict: 0 } : { srv: j.time, old: false }, { pending: false });
    return { ok: true };
  },

  // 還沒傳回家的（遊戲清單上要標出來）
  async waiting() {
    try {
      const keys = await run('readonly', (s) => s.getAllKeys()), out = new Map();
      for (const k of keys) { const [id, kind] = k.split('/'), r = await this.get(id, kind); if (due(r)) out.set(id, [...(out.get(id) || []), kind]); }
      return out;
    } catch { return new Map(); }
  },
  // 補傳：口袋拿到遊戲清單（打開、連上家裡、從遊戲回來）時叫。兩邊都變過的留到開那款遊戲時問。回傳傳了幾份
  flush() {
    this.flushing ??= (async () => {
      let sent = 0;
      for (const [id, kinds] of await this.waiting()) for (const kind of kinds) {
        const r = await this.get(id, kind);
        if (kind === 'sram' && r?.conflict) continue;
        const { ok, conflict } = await this.push(id, kind);
        if (ok) sent++;
        if (!ok && !conflict && vault.online === false) return sent;
      }
      return sent;
    })().finally(() => { this.flushing = null; });
    return this.flushing;
  },
};
