// GBA 頁：機身（pocket_shell.js，跟口袋共用）＋遊戲那一邊——按鍵送進模擬器、遊戲裡的選單。
// 按 MENU 叫出選單，跟掌機一樣全部用十字鍵和 A／B 操作（也可以直接點）。
import { createPad } from './pocket_shell.js?v=2612162116';

const EJS = { b: 0, select: 2, start: 3, up: 4, down: 5, left: 6, right: 7, a: 8, l: 10, r: 11 };
const emu = () => window.EJS_emulator;
const started = () => !!emu()?.started;

export function createShell({ actions }) {
  const $ = (id) => document.getElementById(id);
  const screen = $('screen');
  let ff = false; // 快轉（切換式）

  function setFF(on) {
    ff = on;
    if (started()) emu().gameManager.toggleFastForward(on ? 1 : 0);
    actions.toast(on ? '快轉：開' : '快轉：關');
  }
  let pad = null;
  pad = createPad({
    screen, stage: $('stage'), menuHost: $('hm'),
    actions: {
      down(n) {
        if (!started()) { document.querySelector('.ejs_start_button')?.click(); return false; } // 還沒開始：按什麼都先開遊戲
        if (n in EJS) { emu().gameManager.simulateInput(0, EJS[n], 1); return true; }
        if (n === 'fastForward') { emu().gameManager.toggleFastForward(1); return true; }
        if (n === 'quickSave') actions.quickSave();
        else if (n === 'quickLoad') actions.quickLoad();
        else if (n === 'toggleFastForward') setFF(!ff);
        return false;
      },
      up(n) {
        if (n in EJS) emu()?.gameManager.simulateInput(0, EJS[n], 0);
        else if (n === 'fastForward') emu()?.gameManager.toggleFastForward(ff ? 1 : 0);
      },
      menuRows: () => [
        { id: 'resume', label: '繼續遊戲' },
        { id: 'save', label: '即時存檔', note: '存回家' },
        { id: 'load', label: '讀取即時存檔' },
        ...pad.skinRows(),
        { id: 'ff', label: '快轉', value: ff ? '開' : '關', cyc: true },
        { id: 'restart', label: pad.menu.confirm === 'restart' ? '再按一次 A 重新開始' : '重新開始', confirm: true },
        { id: 'exit', label: '回遊戲清單' },
      ],
      menuChange(row) { if (row.id === 'ff') ff = !ff; }, // 選單關掉、遊戲繼續時才生效
      menuAct(row) {
        const m = pad.menu;
        if (row.id === 'resume') m.hide();
        else if (row.id === 'save') { m.hide(); actions.quickSave(); }
        else if (row.id === 'load') { m.hide(); actions.quickLoad(); }
        else if (row.id === 'restart') { m.hide(); emu()?.gameManager.restart(); actions.toast('重新開始'); }
        else if (row.id === 'exit') { m.hide(); actions.exit(); }
      },
      menuOpen: () => emu()?.pause?.(),
      menuClose: () => { if (started()) { emu()?.play?.(); emu().gameManager.toggleFastForward(ff ? 1 : 0); } },
      statusText: actions.statusText,
      layoutChanged: () => { $('top').hidden = !!pad && !pad.skin.builtin; emu()?.handleResize?.(); }, // 外觀自己有整台機身：頂列收起來
      glowSource: () => screen.querySelector('#game canvas'),
    },
  });
  // 鍵盤：玩的時候按 Esc 叫出選單（選單開著時的鍵盤操作在 pocket_shell.js）
  window.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && !pad.menu.open && started()) { e.preventDefault(); e.stopPropagation(); pad.menu.show(); }
  }, true);
  return pad;
}
