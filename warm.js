// 遊戲頁要用的檔案，停在遊戲牆時就先抓進瀏覽器：模擬器自己是一個等一個抓，隔十分鐘又整批重問，進遊戲會多等好幾秒。
// 漏列一個檔不會壞，只是那個檔要現抓。
const FRESH = 9 * 60e3; // GitHub Pages 的檔案在瀏覽器裡保鮮十分鐘
const FILES = [
  './play.js?v=2612230933', './gba_pad.js?v=2612230933', './gba_keys.js?v=2612230933', './one_hand.js?v=2612230933', './gba.css?v=2612230933', './ejs/loader.js?v=2612230933',
  './app.css?v=2612230933', './ui.js?v=2612230933', './no_zoom.js?v=2612230933', './vault.js?v=2612230933', './covers.js?v=2612230933', './icons.js?v=2612230933', './saves.js?v=2612230933', './sfx.js?v=2612230933', './diag.js?v=2612230933',
  ...['play.html', 'pad/key.webp', 'ejs/emulator.min.js', 'ejs/emulator.min.css', 'ejs/localization/zh-TW.json', 'ejs/cores/reports/mgba.json', 'ejs/compression/extract7z.js'], // 這幾個沒有版號，照模擬器自己要的網址寫
];
let last = 0, ctl = null;

export const warm = {
  start() {
    if (document.hidden || Date.now() - last < FRESH) return;
    last = Date.now();
    ctl = new AbortController();
    const { signal } = ctl;
    Promise.all(FILES.map((u) => fetch(u, { signal, priority: 'low' }).then((r) => r.arrayBuffer()))).then(() => { ctl = null; }, () => {});
  },
  // 還沒抓完就要進遊戲：停手，讓遊戲頁自己抓（換頁時還有下載在跑，瀏覽器不肯把這一頁留著）
  stop() { if (ctl) { ctl.abort(); ctl = null; last = 0; } },
};
