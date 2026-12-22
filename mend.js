// 歌和影片共用：放到一半斷線，自己接回來。
// 隧道常常斷個五到十五秒（2026-12-22 電腦忙的那一小時斷了 11 次），也可能換了網址、票過期。
// 等家裡回話，換新網址、新票，從原來的位置接著放；家裡明明在、卻一直放不了，才說放不了。
import { vault } from './vault.js?v=2612222259';

const TRIES = 5;
const STARVE = 12000; // 沒有報錯，但等資料等了這麼久，也當作斷線

// el＝<audio> 或 <video>。path()＝現在放的是哪個；at(秒)＝記下接回來要從哪裡開始；want()＝使用者想不想讓它放（不能看 el.paused：斷線時瀏覽器會自己變成暫停）；fail()＝放棄
export function mender(el, { path, at, want, fail }, signal) {
  let tries = 0, job = 0, pos = -1, since = Date.now(), good = 0;

  async function mend() {
    const me = ++job;
    if (!path()) return;
    if (el.currentTime > 1) at(el.currentTime);
    if (++tries > TRIES) { fail(); return; }
    if (tries > 1) await new Promise((r) => setTimeout(r, 800 * (tries - 1))); // 家裡一時忙不過來：越等越久
    for (;;) {
      await vault.settle();
      if (me !== job) return;
      try {
        await vault.refreshOrigin();
        vault.dropTicket();
        await vault.ensureTicket(0);
        break;
      } catch (e) {
        if (e.status || e.code) { fail(); return; } // 家裡說不行（鑰匙不對），等也沒用
      }
      if (me !== job) return;
    }
    if (me !== job) return;
    el.src = vault.media(path());
    if (want()) el.play().catch(() => {});
  }

  el.addEventListener('error', () => { if (el.getAttribute('src')) mend(); }, { signal });
  const watch = setInterval(() => {
    const now = Date.now();
    if (el.currentTime !== pos) { // 有在走；穩定走了五秒就把次數歸零
      if (now - since > 2000) good = now;
      pos = el.currentTime; since = now;
      if (now - good > 5000) tries = 0;
      return;
    }
    if (!want() || el.paused || el.ended || el.readyState >= 3 || el.error) { since = now; return; }
    if (now - since > STARVE) { since = now; mend(); }
  }, 1000);
  signal?.addEventListener('abort', () => { job++; clearInterval(watch); });

  return { reset() { tries = 0; job++; since = good = Date.now(); } }; // 換了一首：前面在等的作廢
}
