# 模擬器

- EmulatorJS 4.2.3（GPL-3.0，授權全文 `LICENSE-EmulatorJS-GPL-3.0.txt`），來源 https://github.com/EmulatorJS/EmulatorJS
- mGBA 核心（MPL-2.0；核心檔 `cores/*.data` 內含授權），來源 https://mgba.io/ ，npm `@emulatorjs/core-mgba` 4.2.3

`emulator.min.js` 是 EmulatorJS `data/src/` 幾支原始檔照載入順序接起來的，沒有改內容；`localization/zh-TW.json` 是 zh-CN.json 經 OpenCC s2twp 轉換。產生方式見 MyPocket 專案 `tools/vendor_emulator.py`。
