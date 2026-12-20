// 設定：連線、鑰匙、音效、加到主畫面的做法、測試工具、授權。
import { sfx } from './sfx.js?v=2612201543';
import { esc, toast } from './ui.js?v=2612201543';
import { vault } from './vault.js?v=2612201543';
import { library } from './library.js?v=2612201543';

const VERSION = '2026.12.16';
const mask = (k) => (k ? `${k.slice(0, 4)}••••（已記在這台）` : '還沒有');

export function mount(el) {
  el.innerHTML = '<div class="scroll"><div class="st-list" id="sl"></div></div>';
  const box = el.querySelector('#sl');
  function render() {
    const host = vault.origin ? new URL(vault.origin).host : '還不知道';
    const homeKey = localStorage.getItem('smarthome.key') || '';
    const standalone = navigator.standalone || matchMedia('(display-mode: standalone)').matches;
    box.innerHTML = `
    <section class="st panel"><h3>連線 <span class="code">LINK</span></h3>
      <div class="kv"><span>家裡</span><span>${vault.online == null ? '確認中' : vault.online ? '在線' : esc(vault.lastError || '離線')}</span></div>
      <div class="kv"><span>位址</span><span class="mono">${esc(host)}</span></div>
      <div class="kv"><span>曲庫</span><span>${library.music ? `${library.music.tracks.length} 首` : '—'}</span></div>
      <div class="kv"><span>遊戲庫</span><span>${library.games ? `${library.games.games.length} 款` : '—'}</span></div>
      <div class="kv"><span>書庫</span><span>${library.books ? `${library.books.books.length} 本` : '—'}</span></div>
      <div class="kv"><span>影片</span><span>${library.videos ? `${library.videos.videos.filter((v) => v.ready).length} 部` : '—'}</span></div>
      <div class="kv"><span>這次開啟方式</span><span>${standalone ? '主畫面網頁 App' : '瀏覽器分頁'}</span></div>
      <div class="row2"><button class="btn small" id="relink" type="button">重新連線</button></div>
      <p class="dim" style="margin-top:8px">家裡的電腦關機或睡眠時連不到。位址會自己更新，不用管。</p>
    </section>
    <section class="st panel"><h3>入口鑰匙 <span class="code">KEY</span></h3>
      <div class="kv"><span>口袋</span><span>${esc(mask(vault.key))}</span></div>
      <div class="kv"><span>基地</span><span>${esc(mask(homeKey))}</span></div>
      <input class="search" id="kin" type="text" placeholder="貼上新的口袋鑰匙" autocomplete="off" autocapitalize="off" spellcheck="false" style="margin-top:10px">
      <div class="row2"><button class="btn small primary" id="ksave" type="button">換上</button><button class="btn small" id="kclear" type="button">清掉這台的鑰匙</button></div>
      <p class="dim" style="margin-top:8px">鑰匙在家裡電腦的 <span class="mono">F:\\MyPocket\\door.local.txt</span>。用那裡的網址打開一次就會記住。</p>
    </section>
    <section class="st panel"><h3>音效 <span class="code">SFX</span></h3>
      <button class="switch" id="snd" role="switch" aria-checked="${sfx.enabled}" type="button"><span>選單提示音</span><i></i></button>
      <p class="dim">提示音不會打斷正在播的音樂。</p>
    </section>
    <section class="st panel"><h3>加到主畫面 <span class="code">HOME</span></h3>
      <ol><li>用 Safari 打開口袋（網址要帶鑰匙）。</li><li>點分享按鈕，選「加入主畫面」。</li>
      <li>建議<b>關掉「以網頁 App 開啟」</b>再按「加入」：這樣圖示會開 Safari 分頁，鎖定手機時音樂最穩。</li></ol>
      <p class="dim" style="margin-top:6px">哪一種開法鎖定後能一直播，要用「背景播放測試」實際測過才定。</p>
    </section>
    <section class="st panel"><h3>流量 <span class="code">DATA</span></h3>
      <p class="dim">用行動網路聽歌，一首大約 8 MB；一款遊戲 4～32 MB（第一次開會下載，之後存在手機裡）。</p>
    </section>
    <section class="st panel"><h3>測試工具 <span class="code">TEST</span></h3>
      <div class="row2"><a class="btn small" href="bgtest.html" id="bgt">背景播放測試</a><a class="btn small" href="./?selftest" id="stt">自我檢查</a></div>
    </section>
    <section class="st panel"><h3>關於 <span class="code">ABOUT</span></h3>
      <div class="kv"><span>版本</span><span class="mono">${VERSION}</span></div>
      <p class="dim">歌、遊戲、封面都放在家裡，這個網頁只是門面。GBA 模擬器：EmulatorJS（GPL-3.0）＋ mGBA（MPL-2.0），授權檔在 <a href="ejs/README.md">ejs/</a>。</p>
    </section>`;
    box.querySelector('#relink').onclick = async () => { sfx.select(); await vault.refreshOrigin(); const ok = await vault.ping(); toast(ok ? '家裡在線' : '連不到家裡', !ok); if (ok) { ['music', 'games', 'books', 'videos'].forEach((k) => library.load(k)); } render(); };
    box.querySelector('#ksave').onclick = () => {
      const k = box.querySelector('#kin').value.trim();
      if (k.length < 16) { toast('鑰匙看起來不對', true); return; }
      vault.setKey(k); sfx.done?.(); toast('已換上新鑰匙'); ['music', 'games', 'books', 'videos'].forEach((k) => library.load(k)); render();
    };
    box.querySelector('#kclear').onclick = () => { vault.setKey(''); toast('已清掉這台的鑰匙'); render(); };
    box.querySelector('#snd').onclick = () => { sfx.setEnabled(!sfx.enabled); render(); };
    // 帶著網址上的鑰匙過去（主畫面網頁 App 的儲存和 Safari 分開）
    const h = new URLSearchParams(location.hash.slice(1));
    if (h.get('k')) box.querySelector('#bgt').href = `bgtest.html#k=${encodeURIComponent(h.get('k'))}`;
    if (h.get('k')) box.querySelector('#stt').href = `./?selftest#k=${encodeURIComponent(h.get('k'))}`;
  }
  render();
  const off = vault.onChange(render);
  return off;
}
