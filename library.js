// 曲庫、遊戲庫、書庫、片庫：先用這台裝置上的快取馬上畫出來，再向家裡要新的（version 沒變就不動）。
import { vault } from './vault.js?v=2612222259';

const listeners = new Set();
function cached(key) { try { return JSON.parse(localStorage.getItem(key) || 'null'); } catch { return null; } }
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
      this.error[kind] = e.message;
      this.emit(kind);
      if (!e.status && !e.code) { // 是斷線、不是家裡說不行：接上就再拿一次。家裡在、卻一直拿不到，就越等越久，不要催
        const n = this.missed[kind] = (this.missed[kind] || 0) + 1;
        vault.settle().then(() => setTimeout(() => { if (this.missed[kind] === n) this.load(kind); }, Math.min(30e3, 300 * 2 ** n)));
      }
    } finally {
      this.loading[kind] = false;
    }
  },
};
