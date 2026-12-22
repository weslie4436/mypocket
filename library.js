// 曲庫、遊戲庫、書庫、片庫：先用這台裝置上的快取馬上畫出來，再向家裡要新的（version 沒變就不動）。
import { vault } from './vault.js?v=2612222358';

const listeners = new Set();
function cached(key) { try { const d = JSON.parse(localStorage.getItem(key) || 'null'); return d?.version ? d : null; } catch { return null; } }
function store(key, v) { try { localStorage.setItem(key, JSON.stringify(v)); } catch { /* 空間滿就不快取 */ } }

export const library = {
  music: cached('mypocket.music'), // {version, tracks}
  games: cached('mypocket.games'), // {version, games}
  books: cached('mypocket.books'), // {version, books}
  videos: cached('mypocket.videos'), // {version, videos}
  loading: { music: false, games: false, books: false, videos: false },
  error: { music: '', games: '', books: '', videos: '' },
  missed: {}, // 連續幾次沒拿到

  on(fn) { listeners.add(fn); return () => listeners.delete(fn); },
  emit(kind) { listeners.forEach((fn) => { try { fn(kind); } catch (e) { console.error(e); } }); },

  // 等清單到手：直接打開某本書、某部影片時用（清單可能正在路上，或剛好斷線）。家裡明說不行就不等
  ready(kind, ms = 40e3) {
    if (this[kind] || !vault.key) return Promise.resolve();
    this.load(kind);
    return new Promise((r) => {
      const end = setTimeout(() => { off(); r(); }, ms);
      const off = this.on((k) => { if (k === kind && (this[kind] || !this.missed[kind])) { clearTimeout(end); off(); r(); } });
    });
  },

  // again：家裡說「正在重掃資料夾」（checking）時，過一下再問一次，新放進去的才看得到
  async load(kind, again = false) {
    if (!vault.key || this.loading[kind]) return;
    this.loading[kind] = true;
    try {
      const d = await vault.api(`/api/${kind}/index`);
      const old = this[kind];
      if (d.checking && !again) setTimeout(() => this.load(kind, true), 9000);
      delete d.checking;
      this.missed[kind] = 0;
      this.error[kind] = '';
      // 遊戲的存檔時間每次都可能變，所以遊戲每次都更新；音樂看 version
      if (kind === 'games' || !old || old.version !== d.version) {
        this[kind] = d;
        store(`mypocket.${kind}`, d);
        this.emit(kind);
      }
    } catch (e) {
      const cut = !e.status && !e.code, n = cut ? (this.missed[kind] || 0) + 1 : 0;
      this.error[kind] = e.message;
      this.missed[kind] = n;
      this.emit(kind);
      if (cut) { // 是斷線、不是家裡說不行：接上就再拿一次。家裡在、卻一直拿不到，就越等越久，不要催
        vault.settle().then(() => setTimeout(() => { if (this.missed[kind] === n) this.load(kind); }, Math.min(30e3, 300 * 2 ** n)));
      }
    } finally {
      this.loading[kind] = false;
    }
  },
};
