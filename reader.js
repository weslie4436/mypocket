// 閱讀器（#v=read&b=<id>）。照掌機（F:\RG35XXSP\cairn\books.md、launcher/src/booktext.c）搬到手機直拿。
//
// 文字書：一段一行的文字，在這台即時排版，規則照掌機 booktext.c（見下面 textReader 上方的說明）。
//   一行一行自己斷、自己分頁，只畫目前這一頁。舊頁先收、新頁再推進來（兩頁不疊）。
//   讀到哪記「第幾個字」：換字級、轉橫拿都不會跑掉。頁首左＝所在章、右＝頁數；底部細線兼進度。
// 圖頁書（漫畫）：右翻書點左邊／往右滑＝下一頁（和 FamiBook 一樣），新頁從翻的方向滑進來。
//   整頁：整頁縮進螢幕。半頁：填滿螢幕，分兩段看（直拿時是左右兩半、右翻書右半先；橫拿時上下兩半）。
// 點中間叫出控制列：書架、目錄（文字書）、字級／顯示方式、跳頁。
import { sfx } from './sfx.js?v=2612201543';
import { esc, toast, go, hashParams, wait } from './ui.js?v=2612201543';
import { vault } from './vault.js?v=2612201543';
import { library } from './library.js?v=2612201543';
import { progress } from './progress.js?v=2612201543';

const SIZES = [17, 19, 22];
const SIZE_NAMES = ['小', '中', '大'];
const SIZE_STORE = 'mypocket.readSize';
const MODE_STORE = 'mypocket.readMode';

export function mount(el) {
  el.innerHTML = '<div class="rd"><div class="empty">打開書…</div></div>';
  let cleanup = () => {};
  let dead = false;
  (async () => {
    const id = hashParams().get('b');
    if (!library.books) await library.load('books');
    const b = library.books?.books.find((x) => x.id === id);
    if (dead) return;
    if (!b) {
      el.innerHTML = `<div class="rd"><div class="empty">${library.error.books ? esc(library.error.books) : '找不到這本書'}<br><br>
        <button class="btn" type="button" id="rdx">回書架</button></div></div>`;
      el.querySelector('#rdx').onclick = () => go('books');
      return;
    }
    try { await vault.ensureTicket(); } catch { /* 下面載入時會報錯 */ }
    if (dead) return;
    cleanup = b.type === 'text' ? await textReader(el, b) : pageReader(el, b);
  })().catch((e) => { el.innerHTML = `<div class="rd"><div class="empty">${esc(e.message)}</div></div>`; });
  return () => { dead = true; cleanup(); };
}

// ---------------------------------------------------------------- 共用外框
function frame(el, b, kind) {
  el.innerHTML = `<div class="rd" data-kind="${kind}">
    <div class="rd-head"><span class="rd-ch" id="rch"></span><span class="rd-pg" id="rpg"></span></div>
    <div class="rd-body" id="rbody"></div>
    <div class="rd-foot"><i id="rprog"></i></div>
    <div class="rd-top" id="rtop" hidden>
      <button class="back" id="rback" type="button"><i></i>書架</button>
      <b class="rd-title">${esc(b.title)}</b>
    </div>
    <div class="rd-panel" id="rpanel" hidden>
      <div class="rd-row" id="ropts"></div>
      <div class="rd-row rd-jump"><input class="range" type="range" id="rjump" min="1" max="1" value="1" aria-label="跳到第幾頁"><span id="rjl" class="mono"></span></div>
    </div>
    <div class="rd-toc" id="rtoc" hidden></div>
  </div>`;
  const $ = (id) => el.querySelector(`#${id}`);
  const panel = $('rpanel');
  const top = $('rtop');
  const ctl = {
    $,
    shown: false,
    toggle(force) {
      this.shown = force ?? !this.shown;
      panel.hidden = top.hidden = !this.shown;
      if (this.shown) sfx.select();
    },
  };
  $('rback').onclick = () => { sfx.back(); go('books'); };
  return ctl;
}

// 手勢：點左／中／右三區，或左右滑。回呼 tap(where) where＝'L'|'C'|'R'，swipe(dir) dir＝-1 往左滑、1 往右滑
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
      const x = (e.clientX - r.left) / r.width;
      tap(x < 0.3 ? 'L' : x > 0.7 ? 'R' : 'C');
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
//   字型跟掌機同一套（思源黑體），家裡照這本書用到的字切一份小的；拿不到就用系統字（排法不變）。
// 文字檔格式由 D:\Mybook\booktext\tools\book_text.py 產生（做法在 skill book-text，原理在 D:\Mybook\cairn\book-text-pipeline.md）。
const ROT_IS_CLOSE = new Set('，。、；：？！）」』》〉…—·,.);:!?⁰¹²³⁴⁵⁶⁷⁸⁹⁺'.split('').map((c) => c.codePointAt(0)));
const NO_LINE_START = new Set('，。、；：？！）」』》〉,.);:!?⁰¹²³⁴⁵⁶⁷⁸⁹⁺'.split('').map((c) => c.codePointAt(0)));
const IS_OPEN = new Set('「『（《〈(“‘'.split('').map((c) => c.codePointAt(0)));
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
          const r = await vault.api(`/api/books/font/${id}?w=${w}`, { raw: true, timeout: 45000 });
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

// 樣式：0 內文、1 章標題、2 圖說、3 節標題、4 小標（0–2 同掌機 style_of）
const isHead = (st) => st === 1 || st === 3 || st === 4;
function styleOf(st, size) {
  if (st === 1) { const fs = size + 4; return { fs, bold: true, lh: Math.round(fs * 1.6), before: size * 0.9, after: size * 0.5 }; }
  if (st === 3) { const fs = size + 2; return { fs, bold: true, lh: Math.round(fs * 1.6), before: size * 0.9, after: size * 0.4 }; }
  if (st === 4) return { fs: size, bold: true, lh: Math.round(size * 1.72), before: size * 0.6, after: size * 0.15 };
  if (st === 2) { const fs = size - 4; return { fs, bold: false, lh: Math.round(fs * 1.6), before: size * 0.2, after: size * 0.6 }; }
  return { fs: size, bold: false, lh: Math.round(size * 1.72), before: 0, after: size * 0.42 };
}

// 文字檔 → 乾淨的文字（記號拿掉）＋每段的樣式＋哪些字是粗體。
// 一段一行。行首記號：「| 」表格／方框裡；「# 」「## 」「### 」三級標題；「【圖說】」圖說；「• 」條列。行內「**…**」粗體。
function parseBook(raw) {
  let text = '';
  const paras = [];
  const runs = [];
  for (const rawLine of raw.split('\n')) {
    let ln = rawLine.replace(/^[ \t]+/, '');
    let st = 0, li = '', box = false;
    if (ln.startsWith('| ')) { box = true; ln = ln.slice(2); }
    if (ln.startsWith('### ')) { st = 4; ln = ln.slice(4); }
    else if (ln.startsWith('## ')) { st = 3; ln = ln.slice(3); }
    else if (ln.startsWith('# ')) { st = 1; ln = ln.slice(2); }
    else if (ln.startsWith('【圖說】')) { st = 2; ln = ln.slice(4); }
    else if (/^[•■●▪◆] ?/.test(ln)) { li = '•'; ln = ln.replace(/^[•■●▪◆] ?/, ''); }
    else { const m = /^(\d{1,2}\.) /.exec(ln); if (m) { li = m[1]; ln = ln.slice(m[0].length); } } // 編號的條列
    ln = ln.replace(/^　+/, '').replace(/\s+$/, '');
    // 英文撇號（What’s）：’ 在中文字型裡是全形引號，前後會空一大塊。夾在兩個英文字母中間的換成半形（字數不變，進度不受影響）
    ln = ln.replace(/([A-Za-z])’(?=[A-Za-z])/g, "$1'");
    if (!ln) continue;
    const s = text.length;
    ln.split('**').forEach((part, k) => {
      if (k % 2 && part) runs.push([text.length, text.length + part.length]);
      text += part;
    });
    if (text.length > s) paras.push({ s, e: text.length, st, li, box });
    text += '\n';
  }
  const bold = new Uint8Array(text.length + 1);
  for (const [a, z] of runs) bold.fill(1, a, z);
  return { text, paras, bold };
}

async function textReader(el, b) {
  const [res, hasFont] = await Promise.all([
    vault.api(`/api/books/text/${b.id}`, { raw: true, timeout: 60000 }),
    Promise.race([loadBookFont(b.id), wait(20000).then(() => false)]),
  ]);
  if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error || '拿不到這本書的文字');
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
  // 目前這頁第一個字。書的文字重新校對過（總字數變了）：照原本讀到的比例接回去，不要掉回第一頁
  let anchor = 0;
  if (saved && saved.len > 0 && saved.off > 0) anchor = saved.len === LEN ? saved.off : Math.min(LEN - 1, Math.round((saved.off / saved.len) * LEN));

  // 一段排成好幾行（同掌機 layout_para，多了懸掛縮排、行首行尾禁則、每行的實際寬度）
  function layoutPara(p) {
    const B = SIZES[size];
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

  function layout() {
    const fs = SIZES[size];
    const W0 = body.clientWidth;
    const H = body.clientHeight - 14; // 上 10、下 4
    const cols = Math.max(8, Math.floor((W0 - 36) / fs));
    AVAIL = cols * fs;
    X0 = Math.floor((W0 - AVAIL) / 2);
    lines = [];
    paras.forEach(layoutPara);
    // 分頁：一頁放得下就放；段落之間留白，頁頂不留；標題不孤零零留在頁底
    pageFirst = [0];
    let y = 0, pg = 0;
    for (let i = 0; i < lines.length; i++) {
      const L = lines[i];
      const S = styleOf(L.st, fs);
      let pre = L.first && i > 0 ? styleOf(lines[i - 1].st, fs).after + S.before : 0;
      if (y > 0 && y + pre + S.lh > H) {
        pg++;
        pageFirst[pg] = i;
        y = 0; pre = 0;
        // 上面是標題（可能連著兩級、各一行）：整組帶到這頁
        let k = i;
        while (L.first && k - 1 > pageFirst[pg - 1] && isHead(lines[k - 1].st) && lines[k - 1].first && i - k < 3) k--;
        if (k < i) {
          pageFirst[pg] = k;
          for (let m = k; m < i; m++) {
            const HS = styleOf(lines[m].st, fs);
            if (m > k) y += styleOf(lines[m - 1].st, fs).after + HS.before;
            lines[m].page = pg; lines[m].y = y;
            y += HS.lh;
          }
          pre = styleOf(lines[i - 1].st, fs).after + S.before;
        }
      }
      y += pre;
      L.y = y;
      L.page = pg;
      y += S.lh;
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
  let busy = false;
  async function turn(to, dir) {
    if (to < 0) { toast('已經是第一頁'); return; }
    if (to >= pages) { toast('已經讀完了'); progress.set('book', b.id, { off: anchor, len: LEN, done: 1 }); return; }
    if (busy) return;
    busy = true;
    sfx.move();
    if (dir) await anim.animate([{ transform: 'translateX(0)', opacity: 1 }, { transform: `translateX(${-dir * 28}px)`, opacity: 0 }], { duration: 90, easing: 'ease-in', fill: 'forwards' }).finished;
    page = to;
    anchor = offOf(page);
    paint();
    if (dir) await anim.animate([{ transform: `translateX(${dir * 28}px)`, opacity: 0 }, { transform: 'translateX(0)', opacity: 1 }], { duration: 150, easing: 'ease-out', fill: 'forwards' }).finished;
    busy = false;
    progress.set('book', b.id, { off: anchor, len: LEN, done: page === pages - 1 ? 1 : 0 });
  }
  function relayout() {
    layout();
    page = pageOf(anchor);
    paint();
  }

  // 控制列：書架、目錄、字級
  $('ropts').innerHTML = `<button class="btn small" id="rtocb" type="button">目錄</button>
    <div class="rd-seg" role="group" aria-label="字級">${SIZE_NAMES.map((n, k) => `<button class="chip" data-s="${k}" type="button">${n}</button>`).join('')}</div>
    ${hasFont ? '' : '<span class="rd-note">字型沒拿到，先用系統字</span>'}`;
  const segs = [...el.querySelectorAll('.rd-seg .chip')];
  const markSize = () => segs.forEach((x) => x.classList.toggle('on', +x.dataset.s === size));
  markSize();
  segs.forEach((x) => { x.onclick = () => { size = +x.dataset.s; localStorage.setItem(SIZE_STORE, size); markSize(); sfx.select(); relayout(); }; });
  $('rjump').oninput = () => { $('rjl').textContent = `${$('rjump').value}／${pages}`; };
  $('rjump').onchange = () => { page = +$('rjump').value - 1; anchor = offOf(page); paint(); progress.set('book', b.id, { off: anchor, len: LEN }); };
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
    tap: (w) => { if (ctl.shown && w !== 'C') { ctl.toggle(false); return; } if (w === 'C') ctl.toggle(); else turn(page + (w === 'R' ? 1 : -1), w === 'R' ? 1 : -1); },
    swipe: (d) => turn(page - d, -d),
  });
  const onKey = (e) => {
    if (e.target.closest('input')) return;
    if (e.key === 'ArrowRight' || e.key === 'PageDown' || e.key === ' ') { e.preventDefault(); turn(page + 1, 1); }
    else if (e.key === 'ArrowLeft' || e.key === 'PageUp') { e.preventDefault(); turn(page - 1, -1); }
    else if (e.key === 'Escape') { if (!toc.hidden) toc.hidden = true; else { sfx.back(); go('books'); } e.stopImmediatePropagation(); }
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
  // 看的是書頁那塊本身：收起／叫出控制器時視窗大小不變，只有這塊變高變矮
  const ro = new ResizeObserver(onResize);
  ro.observe(body);
  lastW = body.clientWidth; lastH = body.clientHeight;
  relayout();
  // 測試用：自我檢查看得到
  window.__reader = { kind: 'text', font: hasFont, get page() { return page; }, get pages() { return pages; }, get anchor() { return anchor; },
    get lines() { return lines; }, get avail() { return AVAIL; }, get x0() { return X0; }, get heads() { return heads; }, get len() { return LEN; }, lineText: (L) => text.slice(L.s, L.e), turn: (d) => turn(page + d, d), setSize: (k) => segs[k].click() };
  return () => {
    offG();
    document.removeEventListener('keydown', onKey, true);
    ro.disconnect();
    clearTimeout(rt);
    progress.set('book', b.id, { off: anchor, len: LEN, done: page === pages - 1 ? 1 : 0 }, true);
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
  let img = null, geo = null, part = 0, busy = false, headT;
  const url = (n) => vault.media(`/m/page/${b.id}/${n}`);
  const cache = new Map();
  function preload(n) {
    if (n < 0 || n >= N || cache.has(n)) return;
    const im = new Image();
    im.decoding = 'async';
    im.src = url(n);
    cache.set(n, im);
    if (cache.size > 8) cache.delete(cache.keys().next().value);
  }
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
    if (busy) return;
    busy = true;
    const im = cache.get(n) || new Image();
    if (!cache.has(n)) { im.src = url(n); cache.set(n, im); }
    const wt = setTimeout(() => { $('rwait').hidden = false; }, 300);
    try {
      if (!im.complete || !im.naturalWidth) await new Promise((ok, bad) => { im.onload = ok; im.onerror = () => bad(new Error('這一頁拿不到')); });
      await im.decode?.().catch(() => {});
    } catch (e) {
      clearTimeout(wt); $('rwait').hidden = true; busy = false;
      cache.delete(n);
      toast(vault.online === false ? '家裡離線，書頁拿不到' : e.message, true);
      vault.ensureTicket(3 * 3600e3).catch(() => {});
      return;
    }
    clearTimeout(wt);
    $('rwait').hidden = true;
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
      sfx.move();
      next.animate([{ translate: `${from}px 0`, opacity: 0.2 }, { translate: '0 0', opacity: 1 }], { duration: 160, easing: 'ease-out' });
      old.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 160, fill: 'forwards' });
      await wait(165);
    }
    old?.remove();
    busy = false;
    progress.set('book', b.id, { leaf, pages: N, done: leaf === N - 1 ? 1 : 0 });
    for (const k of [n + 1, n + 2, n - 1]) preload(k);
  }
  function next() { if (geo && part < geo.n - 1) { part++; place(img, geo, part, true); sfx.move(); } else show(leaf + 1, 1); }
  function prev() { if (geo && part > 0) { part--; place(img, geo, part, true); sfx.move(); } else show(leaf - 1, -1, true); }

  $('ropts').innerHTML = `<div class="rd-seg" role="group" aria-label="顯示方式"><button class="chip" data-m="fit" type="button">整頁</button><button class="chip" data-m="half" type="button">半頁</button></div>
    <span class="rd-note">${rtl ? '右翻書：點左邊下一頁' : '點右邊下一頁'}</span>`;
  const segs = [...el.querySelectorAll('.rd-seg .chip')];
  const markMode = () => segs.forEach((s) => s.classList.toggle('on', s.dataset.m === mode));
  markMode();
  segs.forEach((s) => { s.onclick = () => { mode = s.dataset.m; localStorage.setItem(MODE_STORE, mode); markMode(); sfx.select(); if (img) { geo = geometry(img); part = 0; place(img, geo, 0, false); } }; });
  $('rjump').max = N;
  $('rjump').oninput = () => { $('rjl').textContent = `${$('rjump').value}／${N}`; };
  $('rjump').onchange = () => show(+$('rjump').value - 1);

  const fwd = rtl ? 'L' : 'R';
  const offG = gestures(body, {
    tap: (w) => { if (ctl.shown && w !== 'C') { ctl.toggle(false); return; } if (w === 'C') ctl.toggle(); else if (w === fwd) next(); else prev(); },
    swipe: (d) => { if ((rtl && d > 0) || (!rtl && d < 0)) next(); else prev(); },
  });
  const onKey = (e) => {
    if (e.target.closest('input')) return;
    const nextKey = rtl ? 'ArrowLeft' : 'ArrowRight';
    const prevKey = rtl ? 'ArrowRight' : 'ArrowLeft';
    if (e.key === nextKey || e.key === ' ' || e.key === 'PageDown') { e.preventDefault(); next(); }
    else if (e.key === prevKey || e.key === 'PageUp') { e.preventDefault(); prev(); }
    else if (e.key === 'Escape') { sfx.back(); go('books'); e.stopImmediatePropagation(); }
  };
  document.addEventListener('keydown', onKey, true);
  let rt;
  const onResize = () => { clearTimeout(rt); rt = setTimeout(() => { if (img) { geo = geometry(img); part = Math.min(part, geo.n - 1); place(img, geo, part, false); } }, 150); };
  const ro = new ResizeObserver(onResize);
  ro.observe(stage);
  show(leaf);
  window.__reader = { kind: 'pages', get page() { return leaf; }, get pages() { return N; }, get part() { return part; }, get parts() { return geo?.n || 1; }, next, prev, setMode: (m) => segs.find((s) => s.dataset.m === m)?.click() };
  return () => {
    offG();
    clearTimeout(headT);
    document.removeEventListener('keydown', onKey, true);
    ro.disconnect();
    clearTimeout(rt);
    progress.set('book', b.id, { leaf, pages: N, done: leaf === N - 1 ? 1 : 0 }, true);
    delete window.__reader;
  };
}
