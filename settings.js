// 設定：操作（哪一手拿、動態背景）、聲音、連線、進階（鑰匙、加到主畫面、自我檢查、版本）。
import { sfx } from './sfx.js?v=2612222207';
import { esc, toast, hashParams } from './ui.js?v=2612222207';
import { vault } from './vault.js?v=2612222207';
import { library } from './library.js?v=2612222207';
import { particles, LEVELS } from './particles.js?v=2612222207';

const HANDS = [['left', '左手'], ['right', '右手']];
const hand = () => (localStorage.getItem('mypocket.hand') === 'right' ? 'right' : 'left');
// 版本＝這支程式自己網址上的版號（上線時由 tools/bump_door.py 寫入的時間）
const VERSION = (new URL(import.meta.url).searchParams.get('v') || '').replace(/^(\d\d)(\d\d)(\d\d)(\d\d)(\d\d)$/, '20$1.$2.$3 $4:$5');
const seg = (id, name, list, now) => `<div class="st-row"><span>${name}</span><div class="seg" id="${id}" role="group" aria-label="${name}">${list.map(([v, label]) =>
  `<button type="button" data-v="${v}" aria-pressed="${v === now}">${label}</button>`).join('')}</div></div>`;

export function mount(el) {
  el.innerHTML = '<div class="scroll st-scroll"><div class="st-list" id="sl"></div></div>';
  const box = el.querySelector('#sl');
  let open = !vault.key; // 還沒有鑰匙：直接打開進階，貼上就能用
  let busy = false;
  function render() {
    const typed = box.querySelector('#kin')?.value || '';
    const state = busy ? '連線中…' : !vault.key ? '還沒有鑰匙' : vault.online == null ? '確認中…' : vault.online ? '在線' : '連不到';
    const mark = (k) => (k ? '已記在這台' : '還沒有');
    box.innerHTML = `
    <section class="st"><h3>操作</h3>
      ${seg('hand', '拿手機的手', HANDS, hand())}
      ${seg('sky', '動態背景', LEVELS, particles.level)}
    </section>
    <section class="st"><h3>聲音</h3>
      <button class="st-row switch" id="snd" role="switch" aria-checked="${sfx.enabled}" type="button"><span>介面提示音</span><i></i></button>
    </section>
    <section class="st"><h3>連線</h3>
      <div class="st-row"><span>家裡的電腦<small class="${vault.online === false || !vault.key ? 'bad' : ''}">${state}</small></span><button class="btn small" id="relink" type="button"${busy ? ' disabled' : ''}>重新連線</button></div>
    </section>
    <details class="st"${open ? ' open' : ''}><summary>進階</summary>
      <h4>鑰匙</h4>
      <div class="kv"><span>口袋</span><span>${mark(vault.key)}</span></div>
      <div class="kv"><span>基地</span><span>${mark(localStorage.getItem('smarthome.key'))}</span></div>
      <div class="st-key"><input class="search" id="kin" type="text" placeholder="貼上新的口袋鑰匙" autocomplete="off" autocapitalize="off" spellcheck="false" value="${esc(typed)}"><button class="btn small primary" id="ksave" type="button">換上</button></div>
      <p>鑰匙在家裡電腦的 <span class="mono">F:\\MyPocket\\door.local.txt</span>。用那裡的網址打開一次就會記住。</p>
      <h4>加到主畫面</h4>
      <p>用 Safari 打開帶鑰匙的網址，點分享、選「加入主畫面」。把「以網頁 App 開啟」關掉，鎖定手機時音樂最穩。</p>
      <h4>自我檢查</h4>
      <p>靜音跑一遍播放、換歌、歌詞、封面，約一分鐘。</p>
      <a class="btn small" id="stt" href="./?selftest">開始檢查</a>
      <h4>關於</h4>
      <div class="kv"><span>版本</span><span class="mono">${VERSION || '開發中'}</span></div>
      <p>GBA 模擬器：EmulatorJS（GPL-3.0）＋ mGBA（MPL-2.0），<a href="ejs/README.md">授權檔</a>。</p>
    </details>`;
    const on = (id, fn) => { box.querySelector(id).onclick = fn; };
    box.querySelectorAll('#hand button').forEach((b) => { b.onclick = () => { localStorage.setItem('mypocket.hand', b.dataset.v); window.dispatchEvent(new Event('mypocket:hand')); sfx.select(); render(); }; });
    box.querySelectorAll('#sky button').forEach((b) => { b.onclick = () => { particles.setLevel(b.dataset.v); sfx.select(); render(); }; });
    on('#snd', () => { sfx.setEnabled(!sfx.enabled); render(); });
    on('#relink', async () => {
      sfx.select();
      busy = true; render();
      await vault.refreshOrigin();
      const ok = await vault.ping();
      busy = false; render();
      toast(ok ? '家裡在線' : '連不到，家裡的電腦可能關機了', !ok);
      if (ok) reload();
    });
    on('#ksave', () => {
      const k = box.querySelector('#kin').value.trim();
      if (k.length < 16) { toast('鑰匙看起來不對', true); return; }
      box.querySelector('#kin').value = '';
      vault.setKey(k);
      sfx.select(); toast('已換上新鑰匙');
      reload(); render();
    });
    box.querySelector('details').ontoggle = (e) => { open = e.target.open; };
    // 網址上有鑰匙就帶著走（主畫面網頁 App 的儲存和 Safari 分開）
    const k = hashParams().get('k');
    if (k) box.querySelector('#stt').href = `./?selftest#k=${encodeURIComponent(k)}`;
  }
  const reload = () => ['music', 'games', 'books', 'videos'].forEach((k) => library.load(k));
  render();
  particles.scene('dust', () => ({ gain: 0.8, tint: 0.1 }));
  return vault.onChange(render);
}
