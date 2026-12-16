// ?selftest：自動測音樂流程（清單、播放、換曲、循環三段、歌詞跟著換行）。
// 靜音播放，不會吵；結果顯示在畫面上，也寫在 window.__selftest 給自動化讀。
import { vault } from './vault.js?v=2612170140';
import { player } from './player.js?v=2612170140';
import { library } from './library.js?v=2612170140';
import { parseLrc, rowAt } from './lyrics.js?v=2612170140';

const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const until = async (fn, ms = 15000) => { const t0 = Date.now(); while (Date.now() - t0 < ms) { if (await fn()) return true; await wait(100); } return false; };

export async function run() {
  const out = [];
  const box = document.createElement('div');
  box.style.cssText = 'position:fixed;left:8px;right:8px;top:60px;z-index:99;background:#071419;border:1px solid #9fe7ff;padding:12px;font:13px/1.6 ui-monospace,Consolas,monospace;color:#e8f8ff;max-height:70vh;overflow:auto';
  document.body.appendChild(box);
  const log = (ok, msg) => { out.push({ ok, msg }); box.innerHTML = `<b>自我檢查</b><br>${out.map((r) => `${r.ok ? '✓' : '✗'} ${r.msg}`).join('<br>')}`; };
  window.__selftest = { done: false, results: out };
  const a = player.audio;
  const saved = { shuffle: player.shuffle, repeat: player.repeat, muted: a.muted };
  try {
    log(!!vault.key, '有入口鑰匙');
    log(await vault.ping(), `家裡在線（${vault.origin ? new URL(vault.origin).host : '沒有位址'}）`);
    await vault.ensureTicket(); log(!!vault.ticketNow(), '拿到媒體票');
    await library.load('music');
    await until(() => library.music && library.music.tracks.length);
    const tracks = library.music?.tracks || [];
    log(tracks.length > 0, `曲庫 ${tracks.length} 首`);
    player.setLibrary(tracks);
    a.muted = true;
    player.setShuffle(false);
    player.repeat = 'all';
    const ids = tracks.slice(0, 3).map((t) => t.id);
    player.playList(ids, ids[0]);
    log(await until(() => !a.paused && a.currentTime > 0.2), `第一首開始播（${player.current?.title}）`);
    // 換曲：跳到快結尾，等 ended 自己換到下一首
    a.currentTime = Math.max(0, a.duration - 1.2);
    log(await until(() => player.idx === 1 && !a.paused, 8000), `播完自己換下一首（${player.current?.title}）`);
    player.prev(); // 剛開始播（<3 秒）→ 上一首
    log(await until(() => player.idx === 0), '開頭按上一首＝回上一首');
    await until(() => a.currentTime > 3.3, 8000);
    player.prev();
    log(player.idx === 0 && a.currentTime < 1, '播超過 3 秒按上一首＝回到開頭');
    // 循環三段
    player.repeat = 'all';
    player.cycleRepeat(); log(player.repeat === 'one', '循環：全部 → 單曲');
    a.currentTime = Math.max(0, a.duration - 1.2);
    await wait(2200);
    log(player.idx === 0 && !a.paused, '單曲循環：播完重播同一首');
    player.cycleRepeat(); log(player.repeat === 'off', '循環：單曲 → 不循環');
    player.idx = ids.length - 1; player.load(true);
    await until(() => !a.paused && a.duration > 0);
    a.currentTime = Math.max(0, a.duration - 1.2);
    log(await until(() => a.paused, 6000), '不循環：清單最後一首播完就停');
    player.cycleRepeat(); log(player.repeat === 'all', '循環：不循環 → 全部');
    player.idx = ids.length - 1; player.load(true);
    await until(() => !a.paused && a.duration > 0);
    a.currentTime = Math.max(0, a.duration - 1.2);
    log(await until(() => player.idx === 0 && !a.paused, 6000), '全部循環：最後一首播完回到第一首');
    // 隨機：打亂一次，目前這首排第一
    player.setShuffle(true);
    log(player.queue[player.idx] === ids[0] && player.queue.length === ids.length, '隨機：目前這首不變、清單長度不變');
    player.setShuffle(false);
    // 歌詞
    const withLrc = tracks.find((t) => t.hasLrc);
    if (withLrc) {
      const res = await vault.api(`/api/music/lrc/${withLrc.id}`, { raw: true });
      const p = parseLrc(await res.text());
      log(p.rows.length > 0, `歌詞解析 ${p.rows.length} 組（${p.timed ? '有時間軸' : '靜態'}，${withLrc.title}）`);
      if (p.timed && p.rows.length > 2) {
        const r1 = rowAt(p.rows, p.rows[1].t + 0.01), r2 = rowAt(p.rows, p.rows[2].t + 0.01);
        log(r1 === 1 && r2 === 2, '歌詞跟著時間換行');
        log(true, `雙語組數：${p.rows.filter((r) => r.sub.length).length}`);
      }
    } else log(false, '曲庫裡沒有帶歌詞的歌');
    // 封面
    const cov = tracks.find((t) => t.coverId);
    if (cov) {
      const ok = await new Promise((res) => { const im = new Image(); im.onload = () => res(im.naturalWidth > 0); im.onerror = () => res(false); im.src = vault.cover(cov.coverId, 256); });
      log(ok, '封面縮圖載得到');
    }
    // 遊戲清單
    await library.load('games');
    log(!!library.games?.games?.length, `遊戲庫 ${library.games?.games?.length || 0} 款`);
  } catch (e) {
    log(false, `出錯：${e.message}`);
  } finally {
    a.pause();
    a.muted = saved.muted;
    player.shuffle = saved.shuffle;
    player.repeat = saved.repeat;
    const fails = out.filter((r) => !r.ok).length;
    log(fails === 0, fails ? `${fails} 項沒過` : '全部通過');
    window.__selftest.done = true;
    window.__selftest.pass = fails === 0;
  }
}
