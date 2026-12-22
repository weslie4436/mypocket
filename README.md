# 口袋（MyPocket）門面

手機上的音樂播放器、GBA 模擬器與家庭控制入口。這個庫只有門面程式：歌、遊戲、封面都放在家裡的電腦，網頁經由隧道向家裡要，需要入口鑰匙。

- 圖示、動態粒子：自製（SVG、WebGL）
- 提示音：Web Audio 即時合成
- GBA 模擬器：[EmulatorJS](https://github.com/EmulatorJS/EmulatorJS)（GPL-3.0）＋ [mGBA](https://mgba.io/)（MPL-2.0），見 `ejs/README.md`
- `base/`：家庭控制門面（同作者 SmartHome 專案）
