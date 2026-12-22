// 連家裡的口袋保險庫。
// - 入口鑰匙：網址的 ?k= 或 #k= 優先，記在這台裝置。網址不清掉，加入主畫面才帶得走。
// - 隧道網址（VAULT_ORIGIN）會變：連不上時重新抓一次 config.js（加時間戳避開快取）再試。
// - 媒體票：<audio>、<img>、模擬器的網址帶不了標頭，所以先用鑰匙換一張 24 小時的票放在網址上。

const KEY_STORE = 'mypocket.key';
const TICKET_STORE = 'mypocket.ticket';
const HOME_KEY_STORE = 'smarthome.key'; // 基地（SmartHome）的鑰匙；同一個網域，兩個門面共用

function readKey() {
  const q = new URLSearchParams(location.search);
  const h = new URLSearchParams(location.hash.slice(1));
  const k = q.get('k') || h.get('k');
  const hk = q.get('hk') || h.get('hk');
  if (k) localStorage.setItem(KEY_STORE, k);
  if (hk) localStorage.setItem(HOME_KEY_STORE, hk);
  return k || localStorage.getItem(KEY_STORE) || '';
}

// 連不到之後，隔幾秒再問一次。隧道常常斷個五到十五秒，一恢復就要接上；問完這些還不在，就每 10 秒問一次
const AGAIN = [1, 1.5, 2, 2, 2, 2, 2, 3, 3, 3, 5, 5];

const listeners = new Set();
let ticket = null;
try { ticket = JSON.parse(localStorage.getItem(TICKET_STORE) || 'null'); } catch { ticket = null; }

export const vault = {
  key: readKey(),
  origin: (window.VAULT_ORIGIN || '').replace(/\/$/, ''),
  online: null, // null＝還不知道
  lastError: '',
  fails: 0,     // 連續幾次問不到。一次太慢不算離線，連兩次才算
  downAt: 0,    // 從什麼時候開始連不到

  onChange(fn) { listeners.add(fn); return () => listeners.delete(fn); },
  _emit() { listeners.forEach((fn) => { try { fn(this); } catch (e) { console.error(e); } }); },
  _setOnline(on, err = '') {
    if (this.online !== on || this.lastError !== err) {
      if (!on && this.online !== false) this.downAt = Date.now();
      this.online = on;
      this.lastError = err;
      this._emit();
    }
  },

  setKey(k) {
    this.key = k.trim();
    if (this.key) localStorage.setItem(KEY_STORE, this.key);
    else localStorage.removeItem(KEY_STORE);
    ticket = null;
    localStorage.removeItem(TICKET_STORE);
    this._emit();
  },

  // config.js 由家裡的常駐程式改寫並推上 GitHub Pages；隧道換網址時重抓
  async refreshOrigin() {
    try {
      const res = await fetch(`./config.js?ts=${Date.now()}`, { cache: 'no-store' });
      const m = (await res.text()).match(/VAULT_ORIGIN\s*=\s*"(https:\/\/[^"]+)"/);
      if (m && m[1] !== this.origin) {
        this.origin = m[1].replace(/\/$/, '');
        this._emit();
        return true;
      }
    } catch { /* 沒網路 */ }
    return false;
  },

  // 內容也收完才算數：收到一半斷掉、停住，都當成沒拿到（以前會把空的歌單存進手機）
  async _fetch(path, opts = {}, timeout = 20000) {
    const ctl = new AbortController();
    let timer = setTimeout(() => ctl.abort(), timeout);
    try {
      const res = await fetch(this.origin + path, { cache: 'no-store', ...opts, signal: ctl.signal });
      clearTimeout(timer);
      timer = setTimeout(() => ctl.abort(), timeout);
      return new Response(await res.arrayBuffer(), { status: res.status, headers: res.headers });
    } finally {
      clearTimeout(timer);
    }
  },

  // 打 /api/*。連不上就重抓隧道網址再試一次。raw：回傳 Response（存檔用）
  async api(path, { method = 'GET', body, headers = {}, raw = false, timeout } = {}) {
    if (!this.key) throw Object.assign(new Error('還沒有入口鑰匙'), { code: 'nokey' });
    if (!this.origin) await this.refreshOrigin();
    const h = { 'X-Pocket-Key': this.key, ...headers };
    let payload = body;
    if (body && !(body instanceof ArrayBuffer) && !(body instanceof Uint8Array) && !(body instanceof Blob)) {
      h['Content-Type'] = 'application/json';
      payload = JSON.stringify(body);
    }
    let res;
    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        res = await this._fetch(path, { method, headers: h, body: payload }, timeout);
        break;
      } catch (e) {
        if (attempt === 0 && await this.refreshOrigin()) continue;
        this.check(); // 在不在家由最輕的那個端點說了算：某個請求慢，不等於離線
        throw new Error(e.name === 'AbortError' ? '家裡回應太慢，請再試一次' : '連不到家裡');
      }
    }
    this.fails = 0;
    this._setOnline(true);
    if (raw) return res;
    const data = await res.json().catch(() => null);
    if (!res.ok) throw Object.assign(new Error(data?.error || `家裡回應錯誤（${res.status}）`), { status: res.status, data: data || {} });
    if (!data) throw new Error('家裡的回應看不懂');
    return data;
  },

  // 有請求失敗時問一次「在不在」；同時只問一個
  check() {
    this.checking ??= this.ping().finally(() => { this.checking = null; });
    return this.checking;
  },

  async ping() {
    if (!this.origin) await this.refreshOrigin();
    if (!this.origin) { this._setOnline(false, '還不知道家裡的位址'); return false; }
    try {
      const res = await this._fetch('/api/public', {}, 10000);
      const ok = res.ok && (await res.json()).app === 'mypocket';
      if (!ok) throw new Error('bad');
      this.fails = 0;
      this._setOnline(true);
      return true;
    } catch {
      if (await this.refreshOrigin()) return this.ping();
      if (++this.fails >= 2 || this.online == null) this._setOnline(false, '連不到家裡');
      this.back();
      return false;
    }
  },

  // 一直問到家裡回話為止，大家共用同一個
  back() {
    this.backing ??= (async () => {
      for (let n = 0; ; n++) {
        await new Promise((r) => setTimeout(r, (AGAIN[n] || 10) * 1000));
        if (await this.ping()) return;
      }
    })().finally(() => { this.backing = null; });
    return this.backing;
  },
  // 剛才有東西沒拿到：家裡在就馬上回來，不在就等到在
  async settle() { if (!await this.check()) await this.back(); },
  // 同上，但最多等 ms 毫秒；等到了回 true
  settleIn(ms) { return Promise.race([this.settle().then(() => true), new Promise((r) => setTimeout(() => r(false), Math.max(0, ms)))]); },
  // 一定要拿到的（歌詞、節拍、字幕、書的內文）：剛好斷線就等接上再拿。家裡四十秒都不在才算拿不到；alive()＝還需不需要
  async sure(path, opts = {}, alive = () => true) {
    const end = Date.now() + 40e3;
    for (let k = 1; ; k++) {
      try { return await this.api(path, opts); } catch (e) {
        if (e.status || e.code || k >= 5 || !alive()) throw e;
        if (!await this.settleIn(end - Date.now()) || !alive()) throw e;
        await new Promise((r) => setTimeout(r, 400 * k));
      }
    }
  },

  // 媒體票：剩不到 minLeft 毫秒就換新的
  async ensureTicket(minLeft = 3600e3) {
    if (ticket && ticket.expires - Date.now() > minLeft && ticket.key === this.key.slice(0, 6)) return ticket.ticket;
    const r = await this.api('/api/ticket', { method: 'POST' });
    ticket = { ticket: r.ticket, expires: r.expires, key: this.key.slice(0, 6) };
    localStorage.setItem(TICKET_STORE, JSON.stringify(ticket));
    return ticket.ticket;
  },
  ticketNow() { return ticket ? ticket.ticket : ''; },
  dropTicket() { ticket = null; localStorage.removeItem(TICKET_STORE); },

  // 媒體網址（同步，給 <audio>、<img> 用；呼叫前要先 ensureTicket）
  media(path, extra = '') {
    return `${this.origin}${path}?t=${encodeURIComponent(this.ticketNow())}${extra}`;
  },
  cover(id, size = 256) {
    return id ? this.media(`/m/cover/${id}`, `&s=${size}`) : '';
  },
};

// 畫面開著時每 30 秒確認一次家裡在不在
let pingTimer = null;
export function startPing() {
  const tick = () => { if (document.visibilityState === 'visible') vault.ping(); };
  tick();
  clearInterval(pingTimer);
  pingTimer = setInterval(tick, 30000);
  document.addEventListener('visibilitychange', tick);
}
