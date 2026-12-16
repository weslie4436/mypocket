// 讀 .lrc 歌詞（MyCatch 產出；規格見 F:\RG35XXSP\cairn\media.md）。
// - 行首 [mm:ss.xx]，一行可以有好幾個時間戳。
// - 同一個時間戳的兩行＝原文＋翻譯（先原文後翻譯），合成一組。
// - 整份都沒有時間戳＝靜態歌詞，不跟著歌走。
// - 標頭（[ar:] [ti:] [by:]…）、空行、只有時間戳的空行（間奏）都要能處理。

const TS = /\[(\d{1,3}):(\d{1,2})(?:[.:](\d{1,3}))?\]/g;
const HEADER = /^\[(ar|ti|al|by|offset|length|re|ve|au|la|id|#):?[^\]]*\]\s*$/i;

export function parseLrc(text) {
  const groups = new Map(); // 時間（秒）→ 文字行陣列
  const plain = [];
  let offset = 0;
  for (const raw of String(text).replace(/^\uFEFF/, '').split(/\r?\n/)) {
    const line = raw.trim();
    if (!line) continue;
    const off = line.match(/^\[offset:\s*([+-]?\d+)\]/i);
    if (off) { offset = parseInt(off[1], 10) / 1000; continue; }
    if (HEADER.test(line)) continue;
    const times = [];
    let m;
    TS.lastIndex = 0;
    let last = 0;
    while ((m = TS.exec(line))) {
      if (m.index !== last) break; // 時間戳只認行首連續的
      const frac = m[3] ? parseInt(m[3], 10) / (m[3].length === 3 ? 1000 : m[3].length === 2 ? 100 : 10) : 0;
      times.push(parseInt(m[1], 10) * 60 + parseInt(m[2], 10) + frac);
      last = TS.lastIndex;
    }
    const words = line.slice(last).trim();
    if (!times.length) { plain.push(words || line); continue; }
    for (const t of times) {
      const key = Math.round((t - offset) * 100) / 100;
      if (!groups.has(key)) groups.set(key, []);
      if (words) groups.get(key).push(words);
    }
  }
  if (!groups.size) {
    return { timed: false, rows: plain.map((l) => ({ t: 0, main: l, sub: [] })) };
  }
  const rows = [...groups.entries()].sort((a, b) => a[0] - b[0])
    .map(([t, lines]) => ({ t, main: lines[0] || '', sub: lines.slice(1) }));
  return { timed: true, rows };
}

// 目前唱到第幾組（二分搜尋）；還沒開始回 -1
export function rowAt(rows, time) {
  let lo = 0, hi = rows.length - 1, ans = -1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (rows[mid].t <= time + 0.15) { ans = mid; lo = mid + 1; } else hi = mid - 1;
  }
  return ans;
}
