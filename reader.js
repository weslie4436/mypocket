// 閱讀器（#v=read&b=<id>）。照掌機（F:\RG35XXSP\cairn\books.md、launcher/src/booktext.c）搬到手機直拿。
//
// 文字書：一段一行的文字，在這台即時排版，規則照掌機 booktext.c（見下面 textReader 上方的說明）。
//   一行一行自己斷、自己分頁，只畫目前這一頁。舊頁先收、新頁再推進來（兩頁不疊）。
//   讀到哪記「第幾個字」：換字級、轉橫拿都不會跑掉。頁首左＝所在章、右＝頁數；底部細線兼進度。
// 圖頁書（漫畫）：右翻書往右滑＝下一頁，新頁從翻的方向滑進來。
//   整頁：整頁縮進螢幕。半頁：填滿螢幕，分兩段看（直拿時是左右兩半、右翻書右半先；橫拿時上下兩半）。
// 手勢（單手拿也按得到）：點下半部哪裡都是下一頁；往回滑＝上一頁；點上半部叫出工具列（在下面：跳頁、返回、目錄、字級／顯示方式）。
import { sfx } from './sfx.js?v=2612222358';
import { esc, toast, goBack, hashParams, wait } from './ui.js?v=2612222358';
import { ICON } from './icons.js?v=2612222358';
import { particles } from './particles.js?v=2612222358';
import { vault } from './vault.js?v=2612222358';
import { library } from './library.js?v=2612222358';
import { progress } from './progress.js?v=2612222358';

const SIZES = [17, 19, 22];
const SIZE_NAMES = ['小', '中', '大'];
const SIZE_STORE = 'mypocket.readSize';
const MODE_STORE = 'mypocket.readMode';
const HINT_STORE = 'mypocket.readHint';

export function mount(el) {
  el.innerHTML = '<div class="rd"><div class="empty">打開書…</div></div>';
  particles.scene('dust', () => ({ gain: 0 })); // 看書的時候背景不動
  let cleanup = () => {};
  let dead = false;
  const say = (text) => { // 還沒打開、或打不開：說一句，留一顆鍵可以回去
    if (dead) return;
    el.innerHTML = `<div class="rd"><div class="empty">${esc(text)}<br><br><button class="btn" type="button" id="rdx">回書架</button></div></div>`;
    el.querySelector('#rdx').onclick = () => goBack('books');
  };
  const slow = setTimeout(() => say('還在向家裡拿這本書，再等一下'), 5000);
  (async () => {
    const id = hashParams().get('b');
    await library.ready('books');
    if (dead) return;
    const b = library.books?.books.find((x) => x.id === id);
    if (!b) throw new Error(library.books ? '找不到這本書' : library.error.books || '連不到家裡');
    try { await vault.ensureTicket(); } catch { /* 下面載入時會報錯 */ }
    if (dead) return;
    const close = b.type === 'text' ? await textReader(el, b, () => !dead) : pageReader(el, b);
    if (dead) close(); else cleanup = close;
  })().catch((e) => say(e.message)).finally(() => clearTimeout(slow));
  return () => { dead = true; clearTimeout(slow); cleanup(); };
}

// ---------------------------------------------------------------- 共用外框
function frame(el, b, kind) {
  el.innerHTML = `<div class="rd" data-kind="${kind}">
    <div class="rd-head"><span class="rd-ch" id="rch"></span><span class="rd-pg" id="rpg"></span></div>
    <div class="rd-body" id="rbody"></div>
    <div class="rd-foot"><i id="rprog"></i></div>
    <div class="rd-panel" id="rpanel" hidden>
      <b class="rd-title">${esc(b.title)}</b>
      <div class="rd-row rd-jump"><input class="range" type="range" id="rjump" min="1" max="1" value="1" aria-label="跳到第幾頁"><span id="rjl" class="mono"></span></div>
      <div class="rd-row rd-acts"><button class="btn sq" id="rback" type="button" aria-label="回書架">${ICON.back}</button><div class="rd-opts" id="ropts"></div></div>
    </div>
    <div class="rd-toc" id="rtoc" hidden></div>
  </div>`;
  const $ = (id) => el.querySelector(`#${id}`);
  const panel = $('rpanel');
  const ctl = {
    $,
    shown: false,
    toggle(force) {
      this.shown = force ?? !this.shown;
      panel.hidden = !this.shown;
      if (this.shown) sfx.select();
    },
  };
  $('rback').onclick = () => { sfx.back(); goBack('books'); };
  if (!localStorage.getItem(HINT_STORE)) { // 第一次打開書才說一次
    localStorage.setItem(HINT_STORE, '1');
    toast('點下半部翻頁，點上半部叫出工具列');
  }
  return ctl;
}

// 手勢：點上半／下半，或左右滑。回呼 tap(下半部嗎, e, x) x＝點在橫向的幾成，swipe(dir) dir＝-1 往左滑、1 往右滑
function gestures(area, { tap, swipe }) {
  let sx = 0, sy = 0, t0 = 0, id = null;
  const down = (e) => { if (id !== null) return; id = e.pointerId; sx = e.clientX; sy = e.clientY; t0 = Date.now(); };
  const up = (e) => {
    if (e.pointerId !== id) return;
    id = null;
    const dx = e.clientX - sx, dy = e.clientY - sy, dt = Date.now() - t0;
    if (Math.abs(dx) > 40 && Math.abs(dx) > Math.abs(dy) * 1.3 && dt < 800) { swipe(dx < 0 ? -1 : 1); return; }
    if (Math.abs(dx) < 12 && Math.abs(dy) < 12 && dt < 500) {
      const r = area.getBoundingClientRect();
      tap((e.clientY - r.top) / r.height > 0.42, e, (e.clientX - r.left) / r.width);
    }
  };
  const cancel = () => { id = null; };
  area.addEventListener('pointerdown', down);
  area.addEventListener('pointerup', up);
  area.addEventListener('pointercancel', cancel);
  return () => { area.removeEventListener('pointerdown', down); area.removeEventListener('pointerup', up); area.removeEventListener('pointercancel', cancel); };
}

// ---------------------------------------------------------------- 文字書
// 排版照掌機 booktext.c 一條一條搬（不交給瀏覽器斷行，Safari／Chrome 才會一樣、也才會跟掌機一樣整齊）：
//   中文、全形標點一律一個字寬；英數用字型實際量。內文寬＝整數個字、置中。
//   英數單字、破折號「——」、刪節號「……」不拆；行尾放不下的句讀（，。」…）凸出邊界一個字；
//   開頭括號（「（《）不留在行尾、句讀不落在行首（把前一個字一起帶到下一行）。
//   左右對齊：一段裡除了最後一行，每行都撐到右邊界（不滿的差額平均分到字距）——夾英數的行、提早換行的行才不會參差。
//   內文首行縮兩字、行距 1.72、段後 0.42 字；圖說小 4px、行距 1.6、淡色、左邊細線。分頁：一頁放得下就放，頁頂不留段距。
//   標題三級：章（# ，大 4px、左邊一條線）、節（## ，大 2px）、小標（### ，同內文大小的粗體）；都不孤零零留在頁底。
//   條列（• 或「2. 」編號）：圓點／編號在前、內文整段往右一字（懸掛縮排）。表格／方框裡的字（| ）：往右一字、左邊一條直線。
//   **粗體**：書上印粗體的字。
//   註釋編號（上標 ¹²³）：跟著前一個字，不落在行首。
//   圖（【圖】）：原書頁圖裁一塊，放在原來的位置，跟它的圖說綁在同一頁；點一下放大。圖與分隔線（| ---）不佔字數，進度不受影響。
//   字型跟掌機同一套（思源黑體），家裡照這本書用到的字切一份小的；拿不到就用系統字（排法不變）。
// 文字檔格式由 D:\Mybook\booktext\tools\book_text.py 產生（做法在 skill book-text，原理在 D:\Mybook\cairn\book-text-pipeline.md）。
const ROT_IS_CLOSE = new Set('，。、；：？！）」』》〉〕…—·,.);:!?⁰¹²³⁴⁵⁶⁷⁸⁹⁺'.split('').map((c) => c.codePointAt(0)));
const NO_LINE_START = new Set('，。、；：？！）」』》〉〕,.);:!?⁰¹²³⁴⁵⁶⁷⁸⁹⁺'.split('').map((c) => c.codePointAt(0)));
const IS_OPEN = new Set('「『（《〈〔(“‘'.split('').map((c) => c.codePointAt(0)));
const isWord = (c) => (c >= 65 && c <= 90) || (c >= 97 && c <= 122) || (c >= 48 && c <= 57) || c === 39 || c === 45 || c === 37 || c === 46;
const isWide = (c) => c >= 0x2E80 && !(c >= 0xFF61 && c <= 0xFFDC);
const FONT = 'PocketBook';
const FALLBACK = '"PingFang TC", "Noto Sans TC", "Microsoft JhengHei", sans-serif';
const fontCache = new Map(); // 書 id → Promise<boolean>

function loadBookFont(id) {
  if (!fontCache.has(id)) {
    fontCache.set(id, (async () => {
      try {
        const faces = await Promise.all([['r', '400'], ['b', '700']].map(async ([w, weight]) => {
          const r = await vault.sure(`/api/books/font/${id}?w=${w}`, { raw: true, timeout: 45000 });
          if (!r.ok) throw new Error('font');
          const f = new FontFace(FONT, await r.arrayBuffer(), { weight });
          await f.load();
          return f;
        }));
        // 同名的舊字型（上一本書的）拿掉，換這本的
        for (const f of [...document.fonts]) if (f.family === FONT || f.family === `"${FONT}"`) document.fonts.delete(f);
        faces.forEach((f) => document.fonts.add(f));
        return true;
      } catch {
        fontCache.delete(id);
        return false;
      }
    })());
  }
  return fontCache.get(id);
}

// 樣式：0 內文、1 章標題、2 圖說、3 節標題、4 小標（0–2 同掌機 style_of）、5 圖、6 表格的一列（5、6 的高度記在那一行的 h）
const isHead = (st) => st === 1 || st === 3 || st === 4;
function styleOf(st, size) {
  if (st === 1) { const fs = size + 4; return { fs, bold: true, lh: Math.round(fs * 1.6), before: size * 0.9, after: size * 0.5 }; }
  if (st === 3) { const fs = size + 2; return { fs, bold: true, lh: Math.round(fs * 1.6), before: size * 0.9, after: size * 0.4 }; }
  if (st === 4) return { fs: size, bold: true, lh: Math.round(size * 1.72), before: size * 0.6, after: size * 0.15 };
  if (st === 5) return { fs: size, bold: false, lh: 0, before: size * 0.6, after: size * 0.5 };
  if (st === 2) { const fs = size - 4; return { fs, bold: false, lh: Math.round(fs * 1.6), before: size * 0.2, after: size * 0.6 }; }
  if (st === 6) { const fs = size - 4; return { fs, bold: false, lh: Math.round(fs * 1.5), before: 0, after: size * 0.7 }; }
  return { fs: size, bold: false, lh: Math.round(size * 1.72), before: 0, after: size * 0.42 };
}

// 文字檔 → 乾淨的文字（記號拿掉）＋每段的樣式＋哪些字是粗體。
// 圖：【圖】0021L@33 29,111,930,968/960x1280 原色 圖說在上（原書哪半頁@圖頁版第幾頁、那半頁上的範圍／那半頁的大小、註記）
const FIG = /^【圖】(\S+?)@(\d+) (\d+),(\d+),(\d+),(\d+)\/(\d+)x(\d+)(.*)$/;
// 一段一行。行首記號：「| 」表格／方框裡（連著幾列、每列都用全形空格分成一樣多格＝表格，照欄對齊）；「| ---」表格裡的分隔線；「# 」「## 」「### 」三級標題；「【圖說】」圖說；「• 」條列。行內「**…**」粗體。
function parseBook(raw) {
  let text = '';
  const paras = [];
  const runs = [];
  let marks = 0;
  // 不佔字數的一行（圖、分隔線）：位置算在前一段結尾的換行上，連著幾個就往後挪一點點，順序才分得出來
  const mark = (p) => { const s = Math.max(0, text.length - 1) + 0.01 * marks++; paras.push({ s, e: s, st: 0, li: '', box: false, ...p }); };
  // 英文撇號（What’s）：’ 在中文字型裡是全形引號，前後會空一大塊。夾在兩個英文字母中間的換成半形（字數不變，進度不受影響）
  const rows = raw.split('\n').map((t) => t.replace(/^[ \t]+/, '').replace(/([A-Za-z])’(?=[A-Za-z])/g, "$1'"));
  const tables = tablesIn(rows);
  for (let r = 0; r < rows.length; r++) {
    let ln = rows[r];
    const fg = FIG.exec(ln);
    if (fg) {
      const [x0, y0, x1, y1, w, h] = fg.slice(3, 9).map(Number);
      mark({ st: 5, fig: { page: fg[1], leaf: +fg[2], x0, y0, x1, y1, w, h, asis: fg[9].includes('原色'), above: fg[9].includes('圖說在上') } });
      continue;
    }
    if (ln.startsWith('【圖】')) continue; // 看不懂的圖記號：不要當成字印出來
    if (/^\| ---\s*$/.test(ln)) { mark({ box: true, rule: true }); continue; }
    let st = 0, li = '', box = false;
    const put = () => ln.split('**').forEach((part, k) => { // 字接到 text 後面，粗體的範圍記在 runs
      if (k % 2 && part) runs.push([text.length, text.length + part.length]);
      text += part;
    });
    const tb = tables.get(r);
    if (tb) {
      const cells = [], s = text.length;
      for (const cell of ln.slice(2).split('　')) {
        if (cells.length) text += '　';
        const a = text.length;
        ln = cell.trim(); put();
        cells.push([a, text.length]);
      }
      const p = { s, e: text.length, st: 0, li, box: true, tb, cells };
      tb.rows.push(p); paras.push(p); marks = 0;
      text += '\n';
      continue;
    }
    if (ln.startsWith('| ')) { box = true; ln = ln.slice(2); }
    if (ln.startsWith('### ')) { st = 4; ln = ln.slice(4); }
    else if (ln.startsWith('## ')) { st = 3; ln = ln.slice(3); }
    else if (ln.startsWith('# ')) { st = 1; ln = ln.slice(2); }
    else if (ln.startsWith('【圖說】')) { st = 2; ln = ln.slice(4); }
    else if (/^[•■●▪◆] ?/.test(ln)) { li = '•'; ln = ln.replace(/^[•■●▪◆] ?/, ''); }
    else { const m = /^(\d{1,2}\.) /.exec(ln); if (m) { li = m[1]; ln = ln.slice(m[0].length); } } // 編號的條列
    ln = ln.replace(/^　+/, '').replace(/\s+$/, '');
    if (!ln) continue;
    const s = text.length;
    put();
    if (text.length > s) { paras.push({ s, e: text.length, st, li, box }); marks = 0; }
    text += '\n';
  }
  const bold = new Uint8Array(text.length + 1);
  for (const [a, z] of runs) bold.fill(1, a, z);
  return { text, paras, bold };
}

// 哪幾行是表格：連著的「| 」每一行格數都一樣，3～6 格（兩格的是「編號＋一句話」，照方框排比較好讀）
function tablesIn(rows) {
  const at = new Map();
  for (let i = 0; i < rows.length; i++) {
    if (!rows[i].startsWith('| ')) continue;
    let z = i;
    while (rows[z + 1]?.startsWith('| ')) z++;
    const n = rows.slice(i, z + 1).map((t) => t.slice(2).split('　').length);
    if (z > i && n[0] >= 3 && n[0] <= 6 && n.every((c) => c === n[0])) {
      const tb = { rows: [], geo: null };
      for (let k = i; k <= z; k++) at.set(k, tb);
    }
    i = z;
  }
  return at;
}

async function textReader(el, b, alive) {
  const [res, hasFont] = await Promise.all([
    vault.sure(`/api/books/text/${b.id}`, { raw: true, timeout: 60000 }, alive),
    Promise.race([loadBookFont(b.id), wait(20000).then(() => false)]),
  ]);
  if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error || '拿不到這本書的文字');
  if (!alive()) return () => {};
  const { text, paras, bold } = parseBook((await res.text()).replace(/\r\n?/g, '\n'));
  const family = hasFont ? `${FONT}, ${FALLBACK}` : FALLBACK;
  const ctl = frame(el, b, 'text');
  const { $ } = ctl;
  const body = $('rbody');
  body.innerHTML = '<div class="rd-anim" id="ranim"><div class="rd-page" id="rpage"></div></div>';
  const anim = $('ranim');
  const pageEl = $('rpage');
  pageEl.style.fontFamily = family;
  const LEN = text.length;

  // 英數與符號的字寬：放進頁面裡夾在兩個中文字中間量（同一套字型），量過的記起來。
  // 不用畫布量：畫布不知道這是中文內文，破折號「—」量出來是窄的（17px），排進內文卻是全形（19px），整行就凸出去。
  const meter = document.createElement('span');
  meter.style.cssText = `position:absolute;left:-9999px;top:0;visibility:hidden;white-space:pre;font-kerning:none;letter-spacing:0;font-family:${family}`;
  body.appendChild(meter);
  const advCache = new Map();
  const meterWidth = (t, fs, bd) => {
    meter.style.fontSize = `${fs}px`;
    meter.style.fontWeight = bd ? 700 : 400;
    meter.textContent = t;
    return meter.getBoundingClientRect().width;
  };
  function adv(cp, ch, fs, bd) {
    if (isWide(cp)) return fs;
    const k = `${bd ? 'b' : 'r'}${fs}|${ch}`;
    let w = advCache.get(k);
    if (w === undefined) {
      const kb = `${bd ? 'b' : 'r'}${fs}|`;
      let base = advCache.get(kb);
      if (base === undefined) advCache.set(kb, base = meterWidth('中中', fs, bd));
      w = meterWidth(`中${ch}中`, fs, bd) - base;
      if (!(w > 0)) w = fs / 3;
      advCache.set(k, w);
    }
    return w;
  }

  let size = Math.min(2, Math.max(0, +(localStorage.getItem(SIZE_STORE) ?? 1)));
  let lines = [], pageFirst = [0], pages = 1, page = 0, heads = [], X0 = 18, AVAIL = 300;
  const saved = progress.get('book', b.id);
  // 目前這頁第一個字。書的文字重新校對過（總字數變了）：找同一段字接回去；找不到就照原本讀到的比例，不要掉回第一頁
  let anchor = 0;
  if (saved && saved.len > 0 && saved.off > 0) anchor = saved.len === LEN ? saved.off : findPlace(saved);
  function findPlace({ off, len, frag }) {
    const guess = Math.min(LEN - 1, Math.round((off / len) * LEN));
    let best = -1;
    if (frag && frag.trim().length >= 8) {
      for (let i = text.indexOf(frag); i >= 0; i = text.indexOf(frag, i + 1)) if (best < 0 || Math.abs(i - guess) < Math.abs(best - guess)) best = i;
    }
    return best >= 0 ? best : guess;
  }
  const keep = (done, now) => progress.set('book', b.id, { off: anchor, len: LEN, frag: text.substr(Math.floor(anchor), 24), ...(done === undefined ? {} : { done }) }, now);
  // 圖用這本書的圖頁版（同一個封面、同一個書名）的頁圖；沒有圖頁版就只留圖說
  const twin = (library.books?.books || []).find((x) => x.type === 'pages' && ((b.coverId && x.coverId === b.coverId) || x.title === b.title));

  // 一段排成好幾行（同掌機 layout_para，多了懸掛縮排、行首行尾禁則、每行的實際寬度）
  function layoutPara(p) {
    const B = SIZES[size];
    if (p.fig || p.rule) { // 圖、分隔線：自己佔一行，高度記在 h
      if (p.fig && !twin) return;
      lines.push({ s: p.s, e: p.e, st: p.st, first: true, last: true, box: p.box, pad: 0, w: 0, n: 0, room: AVAIL, fig: p.fig, rule: p.rule, h: p.rule ? Math.round(B * 0.6) : 0 });
      return;
    }
    if (p.tb) {
      if (p.tb.rows[0] === p) p.tb.geo = tableGeo(p.tb.rows);
      if (p.tb.geo) { // 每一列是一行，格子裡的折行記在 geo；螢幕太窄排不下（geo 是空的）就照方框裡的字排
        const r = p.tb.rows.indexOf(p);
        lines.push({ s: p.s, e: p.e, st: 6, first: true, last: true, pad: 0, w: 0, n: 0, room: AVAIL, tb: p.tb, r, h: p.tb.geo.h[r] });
        return;
      }
    }
    const S = styleOf(p.st, B);
    const fs = S.fs;
    const pad = (p.box ? B : 0) + (p.li ? (p.li.length > 2 ? 2 * B : B) : 0) + (p.st === 2 ? 12 : 0); // 條列：圓點／一位數編號佔一字，兩位數佔兩字
    const avail = AVAIL - pad;
    let indent = p.st === 0 && !p.li && !p.box;
    let x = indent ? 2 * fs : 0;
    let ls = p.s, first = true, n = 0;
    let lastUnit = p.s, lastCp = 0, lastW = 0, lastN = 0;
    // w＝這行的字實際佔的寬度（不含首行縮排、不含凸出去的句讀、不含行尾空白），n＝字數；左右對齊靠它算字距
    const push = (s, e, w, cnt, hang) => {
      if (indent) w -= 2 * fs;
      while (e > s + 1 && text.charCodeAt(e - 1) === 32) { e--; w -= adv(32, ' ', fs, S.bold); cnt--; }
      lines.push({ s, e, st: p.st, indent, first, li: p.li, box: p.box, pad, w, n: cnt, hang, last: false, room: avail });
      indent = false; first = false;
    };
    let i = p.s;
    while (i < p.e) {
      const cp = text.codePointAt(i);
      if (cp === 32 && i === ls && i > p.s) { ls = ++i; continue; } // 換行後行首的空白不要
      const us = i;
      let ue = i + (cp > 0xFFFF ? 2 : 1);
      const bd = S.bold || bold[i] === 1;
      let uw = adv(cp, text.slice(us, ue), fs, bd);
      let cnt = 1;
      const word = isWord(cp) && cp !== 46;
      if (word) { // 英數單字整個一起
        while (ue < p.e && isWord(text.charCodeAt(ue))) { uw += adv(text.charCodeAt(ue), text[ue], fs, bd); ue++; cnt++; }
      } else if ((cp === 0x2014 || cp === 0x2026) && ue < p.e && text.charCodeAt(ue) === cp) { // —— …… 不拆
        uw += adv(cp, text[ue], fs, bd); ue++; cnt++;
      }
      if (x + uw > avail + 0.5 && i > ls) {
        const nextCp = ue < p.e ? text.codePointAt(ue) : 0;
        if (cnt === 1 && ROT_IS_CLOSE.has(cp) && x + uw <= avail + fs && !NO_LINE_START.has(nextCp)) { // 句讀凸出去，這行到此為止
          push(ls, ue, x, n, true);
          ls = i = ue; x = 0; n = 0; lastCp = 0;
          continue;
        }
        let cut = us, w = x, c = n;
        // 開頭括號不留在行尾、句讀不落在行首：把前一個字一起帶到下一行
        if ((IS_OPEN.has(lastCp) || NO_LINE_START.has(cp)) && lastUnit > ls) { cut = lastUnit; w = x - lastW; c = n - lastN; }
        // 帶走的那個字自己也是句讀（「…獎賞」²。」的「」」）：再往前帶，直到行首不是句讀
        while (cut - 1 > ls && NO_LINE_START.has(text.codePointAt(cut))) { cut--; w -= adv(text.charCodeAt(cut), text[cut], fs, S.bold || bold[cut] === 1); c--; }
        while (cut - 1 > ls && IS_OPEN.has(text.charCodeAt(cut - 1))) { cut--; w -= adv(text.charCodeAt(cut), text[cut], fs, S.bold || bold[cut] === 1); c--; }
        push(ls, cut, w, c, false);
        ls = i = cut; x = 0; n = 0; lastCp = 0;
        continue;
      }
      x += uw; n += cnt;
      lastUnit = us; lastCp = cp; lastW = uw; lastN = cnt;
      i = ue;
    }
    if (i > ls || ls === p.s) push(ls, p.e, x, n, false);
    lines[lines.length - 1].last = true;
  }

  // 表格的欄寬：在螢幕寬度內，找折行最少、也最少把詞從中間拆開的分法，剩下的寬度平均放寬。
  function tableGeo(rows) {
    const B = SIZES[size], S = styleOf(6, B), C = rows[0].cells.length;
    const px = Math.round(S.fs * 0.4), py = Math.round(S.fs * 0.35), u = S.fs / 4; // u＝欄寬一次試多少
    const width = Math.min(body.clientWidth - 16, 30 * B); // 跟圖一樣寬；橫拿或大螢幕不拉太開
    const free = Math.floor((width - C * 2 * px) / u);
    const wrap = ([s, e], w) => { // 用同一套斷行規則折一格
      const keepLines = lines, keepAvail = AVAIL;
      lines = []; AVAIL = w;
      layoutPara({ s, e, st: 6, li: '', box: false });
      const got = lines;
      lines = keepLines; AVAIL = keepAvail;
      return got;
    };
    const cost = (cell, w) => { // 折一次 1 分，把詞從中間拆開 2 分；字塞不進去、超過 6 行＝不行
      const got = wrap(cell, w);
      if (got.length > 6 || got.some((L) => L.w > w + 0.5)) return Infinity;
      return got.slice(1).reduce((t, L) => t + (/^[\p{L}\p{N}]{2}$/u.test(text.slice(L.s - 1, L.s + 1)) ? 2 : 1), 0);
    };
    let best = new Map([[0, { cost: 0, ws: [] }]]); // 前幾欄一共用了多寬 → 分數最低的分法
    for (let c = 0; c < C; c++) {
      const opts = [];
      for (let k = 8, low = Infinity; k <= free && low > 0; k++) {
        const t = rows.reduce((n, r) => n + cost(r.cells[c], k * u), 0);
        if (t < low) { opts.push([k, t]); low = t; }
      }
      const next = new Map();
      for (const [used, b] of best) for (const [k, t] of opts) {
        const o = next.get(used + k);
        if (used + k <= free && (!o || b.cost + t < o.cost)) next.set(used + k, { cost: b.cost + t, ws: [...b.ws, k] });
      }
      best = next;
    }
    let pick = null, used = 0;
    for (const [n, b] of best) if (!pick || b.cost < pick.cost || (b.cost === pick.cost && n < used)) { pick = b; used = n; }
    if (!pick) return null;
    const extra = ((width - C * 2 * px) - used * u) / C;
    let x = 0;
    const cols = pick.ws.map((k) => { const at = x + px; x += k * u + extra + 2 * px; return at; });
    const cells = rows.map((r) => r.cells.map((cell, c) => wrap(cell, pick.ws[c] * u)));
    return { width, cols, cells, h: cells.map((r) => Math.max(...r.map((l) => l.length)) * S.lh + 2 * py) };
  }

  function layout() {
    const fs = SIZES[size];
    const W0 = body.clientWidth;
    const H = body.clientHeight - 14; // 上 10、下 4
    const cols = Math.max(8, Math.floor((W0 - 36) / fs));
    AVAIL = cols * fs;
    X0 = Math.floor((W0 - AVAIL) / 2);
    lines = [];
    paras.forEach(layoutPara);
    const lh = (L) => L.h ?? styleOf(L.st, fs).lh;
    const gap = (i) => (lines[i].first && i > 0 && !(lines[i].tb && lines[i].tb === lines[i - 1].tb) ? styleOf(lines[i - 1].st, fs).after + styleOf(lines[i].st, fs).before : 0);
    const sum = (p, q) => { let t = 0; for (let k = p; k <= q; k++) t += lh(lines[k]) + (k > p ? gap(k) : 0); return t; };
    // 第 i 行換頁時要一起帶走的標題從哪一行開始（可能連著兩三級、可能折成兩行）；沒有就是 i。連著一長串的是目錄，不綁
    const headTop = (i) => {
      if (!lines[i].first && !isHead(lines[i].st)) return i;
      const start = (k) => { while (k > 0 && !lines[k].first) k--; return k; };
      const own = start(i);
      let k = own, n = 0;
      while (k > 0 && isHead(lines[k - 1].st) && n < 4) { k = start(k - 1); n++; }
      return n > 3 ? own : k;
    };
    // 方框裡整行粗體的是小標：跟著下一行，不單獨留在頁底
    const label = (L) => L.box && L.first && L.last && L.e > L.s && bold.subarray(L.s, L.e).every(Boolean);
    lines.forEach((L, i) => {
      let z = i;
      while (z - i < 2 && label(lines[z]) && lines[z + 1]?.box && lines[z + 1].first && !lines[z + 1].rule) z++;
      if (z > i) L.need = sum(i, z);
    });
    layoutFigs(W0, H, lh, gap, sum, headTop);
    // 分頁：一頁放得下就放；段落之間留白，頁頂不留；標題不孤零零留在頁底
    pageFirst = [0];
    let y = 0, pg = 0;
    for (let i = 0; i < lines.length; i++) {
      const L = lines[i];
      let pre = gap(i);
      if (y > 0 && y + pre + (L.need || lh(L)) > H) {
        pg++;
        pageFirst[pg] = i;
        y = 0; pre = 0;
        // 上面是標題：整組帶到這頁
        const k = headTop(i);
        if (k < i && k > pageFirst[pg - 1]) {
          pageFirst[pg] = k;
          for (let m = k; m < i; m++) {
            if (m > k) y += gap(m);
            lines[m].page = pg; lines[m].y = y;
            y += lh(lines[m]);
          }
          pre = gap(i);
        }
      }
      if (L.rule && y === 0) L.h = 0; // 分隔線落在頁頂：不用畫
      y += pre;
      L.y = y;
      L.page = pg;
      y += lh(L);
    }
    pages = lines.length ? pg + 1 : 1;
    heads = [];
    lines.forEach((L, i) => {
      if ((L.st !== 1 && L.st !== 3) || !L.first) return;
      let e = L.e;
      for (let k = i + 1; k < lines.length && lines[k].st === L.st && !lines[k].first; k++) e = lines[k].e;
      heads.push({ page: L.page, text: text.slice(L.s, e), off: L.s, sub: L.st === 3 });
    });
    if (!heads.some((h) => !h.sub)) heads.forEach((h) => { h.sub = false; }); // 整本沒有章標題：節就是最上層
    $('rjump').max = pages;
  }
  // 圖多大：跟內文的比例照書上（書上半頁 960 寬、一個字約 30），最寬到螢幕邊。
  // 圖跟它的圖說是一組，不拆到兩頁（need＝整組的高度）；一頁放不下就把圖縮小，圖說太長的，至少跟著前兩行。表格同理，但不縮，太長就在列與列之間換頁。
  const ZOOM = 14; // 圖右下角外面那個「可放大」記號的高度
  function layoutFigs(W0, H, lh, gap, sum, headTop) {
    const B = SIZES[size];
    for (let i = 0; i < lines.length; i++) {
      const tb = lines[i].tb;
      if (!lines[i].fig && !tb) continue;
      const above = !!tb || lines[i].fig.above;
      let z = i;
      if (tb) while (lines[z + 1]?.tb === tb) z++;
      else while (!above && lines[z + 1]?.fig && !lines[z + 1].fig.above) z++; // 連著兩張共用下面那條圖說
      const figs = tb ? [] : lines.slice(i, z + 1);
      for (const L of figs) {
        const f = L.fig;
        const k = Math.min((W0 - 16) / (f.x1 - f.x0), (B / 30) * (960 / f.w) * 1.05);
        L.w = (f.x1 - f.x0) * k; L.h = (f.y1 - f.y0) * k;
      }
      let a = i, e = z;
      if (above) { while (a > 0 && lines[a - 1].st === 2 && (a === i || !lines[a - 1].last)) a--; }
      else while (lines[e + 1]?.st === 2 && (e === z || !lines[e].last)) e++;
      const h = headTop(a);
      const head = h < a ? sum(h, a - 1) + gap(a) : 0; // 上面緊接著標題：標題會一起帶到新的一頁，要留它的位置
      const room = H - head - 1; // 少 1px：縮到剛好放滿時，小數誤差不會把圖說擠到下一頁
      const figH = figs.reduce((t, L) => t + L.h, 0);
      const under = lines[e].fig ? ZOOM : 0; // 最下面是圖：記號也要放得下
      const rest = sum(a, e) - figH + under;
      if (figs.length && figH + rest > room) {
        const k = Math.min(1, Math.max((room - rest) / figH, Math.min(1, (room * 0.6) / figH)));
        for (const L of figs) { L.w *= k; L.h *= k; }
      }
      let last = e;
      if (sum(a, e) > room) last = tb ? Math.min(z, i + 1) : above ? e : Math.min(e, z + 2);
      lines[a].need = Math.min(room, sum(a, last) + (last === e ? under : 0));
      i = e;
    }
  }
  function pageOf(off) { // 最後一個開頭 <= off 的行在第幾頁
    let lo = 0, hi = lines.length - 1, best = 0;
    while (lo <= hi) { const m = (lo + hi) >> 1; if (lines[m].s <= off) { best = m; lo = m + 1; } else hi = m - 1; }
    return lines.length ? lines[best].page : 0;
  }
  const offOf = (pg) => lines[pageFirst[pg]]?.s ?? 0;
  function chapterOf(pg) { // 這頁第一行所在的章（同掌機 bt_heading_of）
    let t = '';
    for (const h of heads) { if (h.sub) continue; if (h.page <= pg && h.off <= offOf(pg)) t = h.text; else if (h.page > pg) break; }
    return t || b.title;
  }

  // 一行的字（粗體包起來）
  function lineHtml(L) {
    let out = '';
    for (let i = L.s; i < L.e;) {
      let j = i;
      while (j < L.e && bold[j] === bold[i]) j++;
      const t = esc(text.slice(i, j));
      out += bold[i] ? `<b>${t}</b>` : t;
      i = j;
    }
    return out;
  }
  // 左右對齊：不是段落最後一行、也不是標題 → 差額平均分到字距（凸出去的句讀不算在內）
  function spacingOf(L, fs) {
    if (L.last || isHead(L.st)) return 0;
    const gaps = L.hang ? L.n : L.n - 1;
    const slack = L.room - (L.indent ? 2 * fs : 0) - L.w;
    if (gaps < 4 || slack < 0.2 || slack / gaps > fs * 0.18) return 0; // 差太多（英文長字被擠到下一行）就不硬撐，字距太開更難看
    return slack / gaps;
  }

  function draw() {
    const B = SIZES[size];
    const out = [];
    let boxEnd = -1; // 上一行（同一頁）方框直線畫到哪
    for (let i = pageFirst[page]; i < lines.length && lines[i].page === page; i++) {
      const L = lines[i];
      const S = styleOf(L.st, B);
      const top = 10 + L.y;
      if (L.fig) {
        const x = (body.clientWidth - L.w) / 2; // 「可放大」的記號放在圖框外面，不蓋到圖
        out.push(`<div class="rd-fig${L.fig.asis ? ' asis' : ''}" data-i="${i}" style="left:${x.toFixed(1)}px;top:${top.toFixed(1)}px;width:${L.w.toFixed(1)}px;height:${L.h.toFixed(1)}px"></div><i class="rd-zoom" style="left:${(x + L.w - 12).toFixed(1)}px;top:${(top + L.h + 3).toFixed(1)}px"></i>`);
        boxEnd = -1;
        continue;
      }
      if (L.tb) { // 表格的一列：格子裡上下置中；三列以上的，第一列是表頭
        const G = L.tb.geo, x = (body.clientWidth - G.width) / 2, hd = L.r === 0 && L.tb.rows.length > 2;
        out.push(`<i class="rd-tr${hd ? ' hd' : ''}${i === pageFirst[page] || L.r === 0 ? ' top' : ''}" style="left:${x}px;top:${top}px;width:${G.width}px;height:${L.h}px"></i>`);
        G.cells[L.r].forEach((part, c) => part.forEach((P, k) => {
          out.push(`<div class="rd-ln${hd ? ' th' : ''}" style="left:${(x + G.cols[c]).toFixed(1)}px;top:${top + (L.h - part.length * S.lh) / 2 + k * S.lh}px;font-size:${S.fs}px;line-height:${S.lh}px">${lineHtml(P)}</div>`);
        }));
        boxEnd = -1;
        continue;
      }
      if (L.rule) { // 表格的分隔線：直線接著畫，中間一條細橫線
        if (!L.h) continue;
        const y0 = boxEnd >= 0 ? boxEnd : top;
        out.push(`<i class="rd-box" style="left:${X0 + 2}px;top:${y0}px;height:${top + L.h - y0}px"></i><i class="rd-rule" style="left:${X0 + B}px;top:${top + L.h / 2}px;width:${AVAIL - B}px"></i>`);
        boxEnd = top + L.h;
        continue;
      }
      const left = X0 + L.pad + (L.indent ? 2 * S.fs : 0);
      const sp = spacingOf(L, S.fs);
      const css = `left:${left}px;top:${top}px;font-size:${S.fs}px;line-height:${S.lh}px${sp ? `;letter-spacing:${sp.toFixed(3)}px` : ''}`;
      if (L.box) { // 方框裡：左邊一條直線，上下行連起來
        const y0 = boxEnd >= 0 ? boxEnd : top;
        out.push(`<i class="rd-box" style="left:${X0 + 2}px;top:${y0}px;height:${top + S.lh - y0}px"></i>`);
        boxEnd = top + S.lh;
      } else boxEnd = -1;
      if (L.li && L.first) out.push(`<div class="rd-ln rd-bul" style="left:${X0 + (L.box ? B : 0)}px;top:${top}px;font-size:${S.fs}px;line-height:${S.lh}px">${esc(L.li)}</div>`);
      if (L.st === 1) {
        out.push(`<i class="rd-hbar" style="left:${X0 - 12}px;top:${top + (S.lh - S.fs) / 2}px;height:${S.fs}px"></i>`);
        out.push(`<div class="rd-ln h h1" data-i="${i}" style="${css}">${lineHtml(L)}</div>`);
      } else if (L.st === 3 || L.st === 4) {
        out.push(`<div class="rd-ln h ${L.st === 3 ? 'h2' : 'h3'}" data-i="${i}" style="${css}">${lineHtml(L)}</div>`);
      } else if (L.st === 2) {
        out.push(`<i class="rd-cbar" style="left:${X0}px;top:${top}px;height:${S.lh}px"></i>`);
        out.push(`<div class="rd-ln c" data-i="${i}" style="${css}">${lineHtml(L)}</div>`);
      } else {
        out.push(`<div class="rd-ln" data-i="${i}" style="${css}">${lineHtml(L)}</div>`);
      }
    }
    pageEl.innerHTML = out.join('');
    pageEl.querySelectorAll('.rd-fig').forEach((d) => showFig(d, lines[+d.dataset.i]));
    preloadFigs();
  }

  // ---- 圖：原書那半頁的頁圖（圖頁版同一個網址），只露出要看的那一塊 ----
  const imgs = new Map(); // 圖 → <img>（前後幾頁的先抓好，離遠了就放掉）
  function imgOf(f) {
    let im = imgs.get(f);
    if (!im) {
      im = new Image();
      im.decoding = 'async'; im.draggable = false; im.alt = '';
      im.src = vault.media(`/m/page/${twin.id}/${f.leaf}`);
      imgs.set(f, im);
    }
    return im;
  }
  function placeImg(im, f, w) { // 把裁切範圍縮放到寬 w
    const k = w / (f.x1 - f.x0);
    im.style.cssText = `width:${f.w * k}px;height:${f.h * k}px;left:${-f.x0 * k}px;top:${-f.y0 * k}px`;
  }
  function showFig(d, L) {
    const im = imgOf(L.fig);
    placeImg(im, L.fig, L.w);
    d.prepend(im);
    const state = () => { d.classList.toggle('wait', !im.complete); d.classList.toggle('bad', im.complete && !im.naturalWidth); };
    im.onload = im.onerror = state;
    state();
  }
  function retryFig(d, L) { // 票過期、家裡的位址換了、剛好離線：都重新確認一次再抓
    imgs.delete(L.fig);
    d.querySelector('img')?.remove();
    d.classList.remove('bad'); d.classList.add('wait');
    vault.ping().then(() => vault.ensureTicket(3 * 3600e3)).catch(() => {}).then(() => { if (d.isConnected) showFig(d, L); });
  }
  function preloadFigs() {
    if (!twin) return;
    const near = new Set();
    for (let i = pageFirst[Math.max(0, page - 2)]; i < lines.length && lines[i].page <= page + 3; i++) if (lines[i].fig) near.add(lines[i].fig);
    for (const f of imgs.keys()) if (!near.has(f)) imgs.delete(f);
    near.forEach(imgOf);
  }
  // 放大看：點哪裡就放大哪裡。兩指縮放、拖著移動；點一下回到書
  let closeFig = null;
  function openFig(L, at) {
    const f = L.fig;
    const nw = f.x1 - f.x0, nh = f.y1 - f.y0;
    const box = document.createElement('div');
    box.className = `rd-view${f.asis ? ' asis' : ''}`;
    box.innerHTML = '<div class="rd-view-in"></div><button class="btn small" type="button">關閉</button>';
    const inner = box.firstChild;
    const im = imgOf(f).cloneNode();
    inner.appendChild(im);
    el.querySelector('.rd').appendChild(box);
    let k = 1, x = 0, y = 0;
    const W = () => box.clientWidth, H = () => box.clientHeight;
    const fit = () => Math.min(W() / nw, H() / nh);
    const put = () => { // 不能拖到看不見：比畫面小就置中，比畫面大就貼到邊為止
      k = Math.min(Math.max(k, fit()), Math.max(fit() * 5, 2.4));
      const w = nw * k, h = nh * k;
      x = w <= W() ? (W() - w) / 2 : Math.min(0, Math.max(W() - w, x));
      y = h <= H() ? (H() - h) / 2 : Math.min(0, Math.max(H() - h, y));
      inner.style.cssText = `width:${w}px;height:${h}px;transform:translate(${x}px,${y}px)`;
      placeImg(im, f, w);
    };
    const zoom = (nk, cx, cy) => { const r = nk / k; x = cx - (cx - x) * r; y = cy - (cy - y) * r; k = nk; put(); };
    // 一打開：書裡看到的兩倍大，點到的那個地方留在手指下
    let R = box.getBoundingClientRect();
    const D = at.box;
    k = Math.max(fit(), (L.w / nw) * 2);
    x = at.x - R.left - ((at.x - D.left) / D.width) * nw * k;
    y = at.y - R.top - ((at.y - D.top) / D.height) * nh * k;
    put();
    const pts = new Map();
    let moved = 0, d0 = 0, k0 = 1, t0 = 0;
    const mid = () => { const [p, q] = [...pts.values()]; return [(p.x + q.x) / 2 - R.left, (p.y + q.y) / 2 - R.top, Math.hypot(p.x - q.x, p.y - q.y)]; };
    box.addEventListener('pointerdown', (e) => {
      if (e.target.closest('button')) return;
      box.setPointerCapture?.(e.pointerId);
      if (!pts.size) { moved = 0; t0 = Date.now(); }
      pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (pts.size === 2) { d0 = mid()[2]; k0 = k; moved = 99; }
    });
    box.addEventListener('pointermove', (e) => {
      const p = pts.get(e.pointerId);
      if (!p) return;
      if (pts.size === 1) { x += e.clientX - p.x; y += e.clientY - p.y; moved += Math.abs(e.clientX - p.x) + Math.abs(e.clientY - p.y); p.x = e.clientX; p.y = e.clientY; put(); return; }
      const [mx0, my0] = mid();
      p.x = e.clientX; p.y = e.clientY;
      const [mx, my, d] = mid();
      x += mx - mx0; y += my - my0;
      zoom(k0 * (d / Math.max(1, d0)), mx, my);
    });
    const up = (e) => {
      if (!pts.delete(e.pointerId)) return;
      if (pts.size === 1) { d0 = 0; return; }
      if (e.type === 'pointerup' && !pts.size && moved < 10 && Date.now() - t0 < 500) closeFig?.();
    };
    box.addEventListener('pointerup', up);
    box.addEventListener('pointercancel', up);
    box.addEventListener('wheel', (e) => { e.preventDefault(); zoom(k * (e.deltaY < 0 ? 1.15 : 1 / 1.15), e.clientX - R.left, e.clientY - R.top); }, { passive: false });
    box.querySelector('button').onclick = () => closeFig?.();
    const ro = new ResizeObserver(() => { R = box.getBoundingClientRect(); put(); }); // 轉橫拿：照新的大小擺
    ro.observe(box);
    closeFig = (quiet) => { closeFig = null; ro.disconnect(); if (!quiet) sfx.back(); box.remove(); };
    sfx.select();
  }

  function paint() {
    draw();
    $('rch').textContent = chapterOf(page);
    $('rpg').textContent = `${page + 1}／${pages}`;
    $('rprog').style.width = `${((page + 1) / pages) * 100}%`;
    $('rjump').value = page + 1;
    $('rjump').style.setProperty('--p', `${pages > 1 ? (page / (pages - 1)) * 100 : 100}%`);
    $('rjl').textContent = `${page + 1}／${pages}`;
  }
  // 翻到一半又點：記下最後要到哪一頁，動畫接著翻過去，連點幾下就翻幾頁
  let goal = null, gone = false;
  const step = (d) => turn((goal ?? page) + d, d);
  async function turn(to, dir) {
    if (to < 0) { toast('已經是第一頁'); return; }
    if (to >= pages) { toast('已經讀完了'); keep(1); return; }
    closeFig?.(true);
    sfx.move();
    const moving = goal !== null;
    goal = to;
    if (moving) return;
    do {
      if (dir) await anim.animate([{ transform: 'translateX(0)', opacity: 1 }, { transform: `translateX(${-dir * 28}px)`, opacity: 0 }], { duration: 90, easing: 'ease-in', fill: 'forwards' }).finished;
      if (gone) return;
      dir = Math.sign(goal - page) || dir;
      page = goal;
      anchor = offOf(page);
      paint();
      if (dir) await anim.animate([{ transform: `translateX(${dir * 28}px)`, opacity: 0 }, { transform: 'translateX(0)', opacity: 1 }], { duration: 150, easing: 'ease-out', fill: 'forwards' }).finished;
      if (gone) return;
    } while (goal !== page);
    goal = null;
    keep(page === pages - 1 ? 1 : 0);
  }
  function relayout() {
    layout();
    page = pageOf(anchor);
    paint();
  }

  // 工具列：目錄、字級
  $('ropts').innerHTML = `<button class="btn small" id="rtocb" type="button">目錄</button>
    <div class="rd-seg" role="group" aria-label="字級">${SIZE_NAMES.map((n, k) => `<button class="chip" data-s="${k}" type="button">${n}</button>`).join('')}</div>
    ${hasFont ? '' : '<span class="rd-note">字型沒拿到，先用系統字</span>'}`;
  const segs = [...el.querySelectorAll('.rd-seg .chip')];
  const markSize = () => segs.forEach((x) => x.classList.toggle('on', +x.dataset.s === size));
  markSize();
  segs.forEach((x) => { x.onclick = () => { size = +x.dataset.s; localStorage.setItem(SIZE_STORE, size); markSize(); sfx.select(); relayout(); }; });
  $('rjump').oninput = () => { $('rjl').textContent = `${$('rjump').value}／${pages}`; };
  $('rjump').onchange = () => { page = +$('rjump').value - 1; anchor = offOf(page); paint(); keep(); };
  const toc = $('rtoc');
  $('rtocb').onclick = () => {
    sfx.select();
    toc.innerHTML = `<div class="rd-toc-h"><b>目錄</b><button class="btn small" id="rtocx" type="button">關閉</button></div>
      <div class="rd-toc-list">${heads.length ? heads.map((h, k) => `<button type="button" data-k="${k}" class="${h.sub ? 'sub ' : ''}${h.page <= page && (heads[k + 1]?.page ?? Infinity) > page ? 'on' : ''}"><span>${esc(h.text)}</span><i class="mono">${h.page + 1}</i></button>`).join('') : '<div class="empty">這本書沒有章節標題</div>'}</div>`;
    toc.hidden = false;
    toc.querySelector('.on')?.scrollIntoView({ block: 'center' });
    toc.querySelector('#rtocx').onclick = () => { toc.hidden = true; };
    toc.querySelectorAll('[data-k]').forEach((x) => { x.onclick = () => { toc.hidden = true; ctl.toggle(false); turn(heads[+x.dataset.k].page, 1); }; });
  };

  const offG = gestures(body, {
    tap: (low, e, x) => {
      if (ctl.shown) { ctl.toggle(false); return; }
      const d = e.target.closest?.('.rd-fig');
      if (d && (!low || (x > 0.16 && x < 0.84))) { // 點到圖就放大；下半部的最外緣照樣翻頁，拇指翻頁的習慣不會被圖打斷
        const L = lines[+d.dataset.i];
        if (d.classList.contains('bad')) retryFig(d, L); else openFig(L, { x: e.clientX, y: e.clientY, box: d.getBoundingClientRect() });
        return;
      }
      if (low) step(1); else ctl.toggle();
    },
    swipe: (d) => step(-d),
  });
  const onKey = (e) => {
    if (e.target.closest('input')) return;
    if (e.key === 'ArrowRight' || e.key === 'PageDown' || e.key === ' ') { e.preventDefault(); step(1); }
    else if (e.key === 'ArrowLeft' || e.key === 'PageUp') { e.preventDefault(); step(-1); }
    else if (e.key === 'Escape') { if (closeFig) closeFig(); else if (!toc.hidden) toc.hidden = true; else { sfx.back(); goBack('books'); } e.stopImmediatePropagation(); }
  };
  document.addEventListener('keydown', onKey, true);
  let rt, lastW = 0, lastH = 0;
  const onResize = () => {
    clearTimeout(rt);
    rt = setTimeout(() => { // 尺寸真的變了才重排
      if (!body.clientHeight || (body.clientWidth === lastW && body.clientHeight === lastH)) return;
      lastW = body.clientWidth; lastH = body.clientHeight;
      relayout();
    }, 150);
  };
  const ro = new ResizeObserver(onResize);
  ro.observe(body);
  lastW = body.clientWidth; lastH = body.clientHeight;
  relayout();
  // 測試用：自我檢查看得到
  window.__reader = { kind: 'text', font: hasFont, get page() { return page; }, get pages() { return pages; }, get anchor() { return anchor; },
    get lines() { return lines; }, get avail() { return AVAIL; }, get x0() { return X0; }, get heads() { return heads; }, get len() { return LEN; }, lineText: (L) => text.slice(L.s, L.e), turn: step, setSize: (k) => segs[k].click() };
  return () => {
    gone = true;
    offG();
    closeFig?.(true);
    document.removeEventListener('keydown', onKey, true);
    ro.disconnect();
    clearTimeout(rt);
    keep(page === pages - 1 ? 1 : 0, true);
    delete window.__reader;
  };
}

// ---------------------------------------------------------------- 圖頁書
function pageReader(el, b) {
  const ctl = frame(el, b, 'pages');
  const { $ } = ctl;
  const body = $('rbody');
  body.innerHTML = '<div class="rd-stage" id="rstage"></div><div class="rd-wait" id="rwait" hidden>讀取中…</div>';
  const stage = $('rstage');
  const rtl = !!b.rtl;
  const N = b.pages;
  const saved = progress.get('book', b.id);
  let leaf = saved ? saved.leaf : (b.famiDone ? 0 : b.famiLeaf || 0);
  leaf = Math.max(0, Math.min(N - 1, leaf || 0));
  let mode = localStorage.getItem(MODE_STORE) === 'half' ? 'half' : 'fit';
  let img = null, geo = null, part = 0, headT, waitT;
  let goal = leaf, job = 0, busy = false; // goal＝正要翻過去的那一頁；busy＝那一頁還在讀；job＝第幾次翻，舊的作廢
  // ---- 頁圖：看的這頁和前後幾頁先抓好。翻過去的取消，頻寬讓給現在這頁；抓失敗、停住的等家裡回話再抓 ----
  const near = new Map(); // 第幾頁 → <img>
  const STALL = 20000;
  function fetchPage(n) {
    let im = near.get(n);
    if (im && !(im.complete && !im.naturalWidth)) return im; // 有了，或正在抓；抓失敗過的重來
    im = new Image();
    im.decoding = 'async';
    im.fetchPriority = n === goal ? 'high' : 'low';
    im.src = vault.media(`/m/page/${b.id}/${n}`);
    near.set(n, im);
    return im;
  }
  function drop(n, im = near.get(n)) {
    if (im && !im.complete) im.src = '';
    if (near.get(n) === im) near.delete(n);
  }
  async function pull(n, alive) {
    for (let k = 1; ; k++) {
      const im = fetchPage(n);
      if (!im.complete) {
        await new Promise((r) => { const t = setTimeout(r, STALL); for (const ev of ['load', 'error']) im.addEventListener(ev, () => { clearTimeout(t); r(); }, { once: true }); });
      }
      if (!alive()) return null;
      if (im.complete && im.naturalWidth) { await im.decode?.().catch(() => {}); return im; }
      drop(n, im);
      if (k >= 3) throw new Error('這一頁拿不到');
      await vault.settle();
      await vault.ensureTicket(60e3).catch(() => {});
      await wait(400 * k);
      if (!alive()) return null;
    }
  }
  const still = () => { clearTimeout(waitT); $('rwait').hidden = true; };
  // 幾何：整頁＝contain；半頁＝cover，多出來的那一邊分段看
  function geometry(im) {
    const W = stage.clientWidth, H = stage.clientHeight;
    const nw = im.naturalWidth || 1, nh = im.naturalHeight || 1;
    const fit = Math.min(W / nw, H / nh);
    let s = fit, n = 1, axis = '';
    if (mode === 'half') {
      const cover = Math.max(W / nw, H / nh);
      if (cover / fit > 1.12) {
        s = cover;
        axis = nw * s - W > 1 ? 'x' : 'y';
        const view = axis === 'x' ? W : H, full = axis === 'x' ? nw * s : nh * s;
        n = Math.max(2, Math.ceil(full / (view * 0.92)));
      }
    }
    return { W, H, w: nw * s, h: nh * s, n, axis };
  }
  function place(im, g, k, animate) {
    let x = (g.W - g.w) / 2, y = (g.H - g.h) / 2;
    if (g.axis === 'x') { const over = g.w - g.W; const t = g.n > 1 ? k / (g.n - 1) : 0; x = rtl ? -over * (1 - t) : -over * t; }
    if (g.axis === 'y') { const over = g.h - g.H; y = -over * (g.n > 1 ? k / (g.n - 1) : 0); }
    im.style.width = `${g.w}px`;
    im.style.height = `${g.h}px`;
    im.style.transition = animate ? 'transform 220ms ease-out' : 'none';
    im.style.transform = `translate(${x}px, ${y}px)`;
  }
  function head() {
    $('rch').textContent = b.title;
    $('rpg').textContent = `${leaf + 1}／${N}`;
    $('rprog').style.width = `${((leaf + 1) / N) * 100}%`;
    $('rjump').value = leaf + 1;
    $('rjump').style.setProperty('--p', `${N > 1 ? (leaf / (N - 1)) * 100 : 100}%`);
    $('rjl').textContent = `${leaf + 1}／${N}`;
    // 頁碼翻頁後顯示 1.6 秒
    el.querySelector('.rd-head').classList.add('show');
    clearTimeout(headT);
    headT = setTimeout(() => el.querySelector('.rd-head')?.classList.remove('show'), 1600);
  }
  async function show(n, dir = 0, atEnd = false) {
    if (n < 0) { toast('已經是第一頁'); return; }
    if (n >= N) { toast('已經是最後一頁'); progress.set('book', b.id, { leaf: N - 1, pages: N, done: 1 }); return; }
    const me = ++job;
    goal = n;
    busy = true;
    if (dir) sfx.move();
    for (const k of [...near.keys()]) if (k < n - 2 || k > n + 3) drop(k);
    clearTimeout(waitT);
    waitT = setTimeout(() => { $('rwait').hidden = false; }, 300);
    let im;
    try {
      im = await pull(n, () => me === job);
    } catch (e) {
      if (me !== job) return;
      goal = leaf;
      busy = false;
      still();
      toast(vault.online === false ? '家裡離線，書頁拿不到' : e.message, true);
      return;
    }
    if (me !== job || !im) return; // 又翻了一頁，或已經離開
    busy = false;
    still();
    const next = im.cloneNode();
    next.className = 'rd-img';
    next.alt = `第 ${n + 1} 頁`;
    next.draggable = false;
    geo = geometry(im);
    part = atEnd ? geo.n - 1 : 0;
    place(next, geo, part, false);
    stage.appendChild(next);
    const old = img;
    img = next;
    leaf = n;
    head();
    if (dir && old) {
      // 新頁從翻的方向滑進來：右翻書的下一頁從左邊進來
      const from = (rtl ? -1 : 1) * dir * stage.clientWidth * 0.35;
      next.animate([{ translate: `${from}px 0`, opacity: 0.2 }, { translate: '0 0', opacity: 1 }], { duration: 160, easing: 'ease-out' });
      old.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 160, fill: 'forwards' });
      setTimeout(() => old.remove(), 165);
    } else old?.remove();
    progress.set('book', b.id, { leaf, pages: N, done: leaf === N - 1 ? 1 : 0 });
    for (const k of [n + 1, n + 2, n - 1]) if (k >= 0 && k < N) fetchPage(k);
  }
  // 那一頁還沒來又翻：連翻就直接往更後面去；已經寫著「讀取中」就不理（多半是急著再點，不要跳過沒看到的頁），往回翻＝不去了。
  // 剛打開的第一頁拿不到時，點一下＝再拿一次
  function going(d) {
    if (!busy) { if (img) return false; show(leaf); }
    else if (img && $('rwait').hidden) show(goal + d, d, d < 0);
    else if (img && d === Math.sign(leaf - goal)) { job++; goal = leaf; busy = false; still(); }
    return true;
  }
  function next() { if (going(1)) return; if (geo && part < geo.n - 1) { part++; place(img, geo, part, true); sfx.move(); } else show(leaf + 1, 1); }
  function prev() { if (going(-1)) return; if (geo && part > 0) { part--; place(img, geo, part, true); sfx.move(); } else show(leaf - 1, -1, true); }

  $('ropts').innerHTML = `<div class="rd-seg" role="group" aria-label="顯示方式"><button class="chip" data-m="fit" type="button">整頁</button><button class="chip" data-m="half" type="button">半頁</button></div>`;
  const segs = [...el.querySelectorAll('.rd-seg .chip')];
  const markMode = () => segs.forEach((s) => s.classList.toggle('on', s.dataset.m === mode));
  markMode();
  segs.forEach((s) => { s.onclick = () => { mode = s.dataset.m; localStorage.setItem(MODE_STORE, mode); markMode(); sfx.select(); if (img) { geo = geometry(img); part = 0; place(img, geo, 0, false); } }; });
  $('rjump').max = N;
  $('rjump').oninput = () => { $('rjl').textContent = `${$('rjump').value}／${N}`; };
  $('rjump').onchange = () => show(+$('rjump').value - 1);

  const offG = gestures(body, {
    tap: (low) => { if (ctl.shown) ctl.toggle(false); else if (low) next(); else ctl.toggle(); },
    swipe: (d) => { if ((rtl && d > 0) || (!rtl && d < 0)) next(); else prev(); },
  });
  const onKey = (e) => {
    if (e.target.closest('input')) return;
    const nextKey = rtl ? 'ArrowLeft' : 'ArrowRight';
    const prevKey = rtl ? 'ArrowRight' : 'ArrowLeft';
    if (e.key === nextKey || e.key === ' ' || e.key === 'PageDown') { e.preventDefault(); next(); }
    else if (e.key === prevKey || e.key === 'PageUp') { e.preventDefault(); prev(); }
    else if (e.key === 'Escape') { sfx.back(); goBack('books'); e.stopImmediatePropagation(); }
  };
  document.addEventListener('keydown', onKey, true);
  let rt;
  const onResize = () => { clearTimeout(rt); rt = setTimeout(() => { if (img) { geo = geometry(img); part = Math.min(part, geo.n - 1); place(img, geo, part, false); } }, 150); };
  const ro = new ResizeObserver(onResize);
  ro.observe(stage);
  show(leaf);
  window.__reader = { kind: 'pages', get goal() { return goal; }, get page() { return leaf; }, get pages() { return N; }, get part() { return part; }, get parts() { return geo?.n || 1; }, next, prev, setMode: (m) => segs.find((s) => s.dataset.m === m)?.click() };
  return () => {
    job++;
    clearTimeout(waitT);
    for (const k of [...near.keys()]) drop(k);
    offG();
    clearTimeout(headT);
    document.removeEventListener('keydown', onKey, true);
    ro.disconnect();
    clearTimeout(rt);
    progress.set('book', b.id, { leaf, pages: N, done: leaf === N - 1 ? 1 : 0 }, true);
    delete window.__reader;
  };
}
