// 曲庫與遊戲庫：先用這台裝置上的快取馬上畫出來，再向家裡要新的（version 沒變就不動）。
import { vault } from './vault.js?v=2612161617';

const listeners = new Set();
function cached(key) { try { return JSON.parse(localStorage.getItem(key) || 'null'); } catch { return null; } }
function store(key, v) { try { localStorage.setItem(key, JSON.stringify(v)); } catch { /* 空間滿就不快取 */ } }

export const library = {
  music: cached('mypocket.music'), // {version, tracks}
  games: cached('mypocket.games'), // {version, games}
  loading: { music: false, games: false },
  error: { music: '', games: '' },

  on(fn) { listeners.add(fn); return () => listeners.delete(fn); },
  emit(kind) { listeners.forEach((fn) => { try { fn(kind); } catch (e) { console.error(e); } }); },

  async load(kind) {
    if (!vault.key || this.loading[kind]) return;
    this.loading[kind] = true;
    try {
      const d = await vault.api(kind === 'music' ? '/api/music/index' : '/api/games/index');
      const old = this[kind];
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
    } finally {
      this.loading[kind] = false;
    }
  },
};
