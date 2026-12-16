// 首頁：全息投影台（設計稿 v5 改成手機直向）。左右滑換項目、點投影物進入；鍵盤 ←→ Enter、手把左右＋A 也行。
import { sfx } from './sfx.js?v=2612170037';
import { esc, toast, go, wait } from './ui.js?v=2612170037';
import { player } from './player.js?v=2612170037';
import { library } from './library.js?v=2612170037';

export const ITEMS = [
  { id: 'gba', nm: 'GBA', code: 'GBA', art: 'gba-sp.png', dive: [50, 30],
    sub: () => { const g = library.games?.games; return g ? `${g.length} 款　繁中 ${g.filter((x) => x.tag === '繁中').length} 款` : '遊戲庫在家裡'; } },
  { id: 'music', nm: '音樂', code: 'MUSIC', art: 'music-a.png', dive: [50, 29],
    sub: () => { const t = player.current; if (t) return `${player.playing ? '播放中' : '暫停'}：${t.title}`; const n = library.music?.tracks?.length; return n ? `${n} 首` : '音樂庫在家裡'; } },
  { id: 'books', nm: '電子書', code: 'BOOKS', art: 'books.png', dive: [50, 40],
    sub: () => { const b = library.books?.books; return b ? `${b.length} 本　來自 FamiBook` : '書庫在家裡'; } },
  { id: 'videos', nm: '影片', code: 'VIDEO', art: 'video.png', dive: [50, 42],
    sub: () => { const v = library.videos?.videos; if (!v) return '影片在家裡'; const r = v.filter((x) => x.ready).length; return r < v.length ? `${r} 部可看　${v.length - r} 部轉檔中` : `${v.length} 部`; } },
  { id: 'base', nm: '基地', code: 'BASE', art: 'base.png', dive: [50, 45], sub: () => '控制家裡的設備' },
  { id: 'settings', nm: '設定', code: 'SETTINGS', art: 'settings.png', dive: [50, 42], sub: () => '連線、鑰匙、音效' },
];
const IDX_STORE = 'mypocket.homeIdx';
const MOTES = Array.from({ length: 12 }, (_, k) => `<i style="left:${(k * 37) % 100}%;animation-delay:-${(k * 911) % 2800}ms;animation-duration:${2400 + (k * 173) % 900}ms"></i>`).join('');
const wrap = (i) => (i + ITEMS.length) % ITEMS.length;
const anim = (el, kf, ms, easing = 'ease-out') => { el.animate(kf, { duration: ms, easing, fill: 'forwards' }); return wait(ms); };

function objHTML(c, side) {
  const u = `holo/${c.art}`;
  if (side) return `<div class="o3d"><img class="art" src="${u}" alt=""></div>`;
  return `<div class="o3d"><img class="art" src="${u}" alt=""><img class="ghost g1" src="${u}" alt=""><img class="ghost g2" src="${u}" alt="">
    <div class="sweep" style="-webkit-mask-image:url('${u}');mask-image:url('${u}')"></div></div>`;
}

export function mount(el, { first }) {
  let idx = Math.min(ITEMS.length - 1, Math.max(0, +localStorage.getItem(IDX_STORE) || 0));
  let busy = false;
  let token = 0;
  el.innerHTML = `<div class="hs" id="hs">
    <div class="floorwrap" id="floor"><div class="floor3d"></div></div>
    <button class="h-side l" id="hl" type="button" aria-label="上一項"></button><button class="h-side r" id="hr" type="button" aria-label="下一項"></button>
    <i class="chev l" id="cl"></i><i class="chev r" id="cr"></i>
    <div class="h-main"><div class="pedestal" id="ped"><i class="r1"></i><i class="r2"></i><i class="r3"></i></div>
      <div class="motes">${MOTES}</div><div class="beam" id="beam"></div>
      <div class="h-obj" id="hobj" role="button" tabindex="0"></div><div class="scanedge" id="sedge"></div></div>
    <div class="h-title" id="ht"></div>
    <div class="h-ticks" id="hticks">${ITEMS.map(() => '<i></i>').join('')}</div>
    <button class="btn h-enter" id="henter" type="button">進入</button>
    <p class="h-hint">左右滑動切換　點投影進入</p>
  </div><div class="whiteout" id="wo"></div>`;
  // 動畫途中換頁時元素已不在：給一個不掛在畫面上的空殼，免得報錯
  const q = (id) => el.querySelector(`#${id}`) || document.createElement('div');
  const obj = q('hobj');

  function fill() {
    const c = ITEMS[idx];
    obj.innerHTML = objHTML(c);
    obj.setAttribute('aria-label', `進入${c.nm}`);
    [['hl', wrap(idx - 1)], ['hr', wrap(idx + 1)]].forEach(([id, j]) => {
      q(id).innerHTML = objHTML(ITEMS[j], true) + `<span class="nm">${esc(ITEMS[j].nm)}</span>`;
    });
    q('ht').innerHTML = `<div class="code">${String(idx + 1).padStart(2, '0')} / ${String(ITEMS.length).padStart(2, '0')}　${c.code}</div>
      <h2>${esc(c.nm)}</h2><div class="sub"><span>${esc(c.sub())}</span>${c.soon ? '<span class="tag">規劃中</span>' : ''}</div>`;
    q('henter').textContent = c.soon ? '規劃中' : c.ext ? '開啟 FamiBook' : `進入${c.nm}`;
    el.querySelectorAll('#hticks i').forEach((t, k) => t.classList.toggle('on', k === idx));
    localStorage.setItem(IDX_STORE, idx);
  }
  function reveal(ms = 240) {
    obj.animate([{ clipPath: 'inset(100% 0 0 0)', filter: 'brightness(1.9)' }, { clipPath: 'inset(0% 0 0 0)', filter: 'brightness(1)' }], { duration: ms, easing: 'cubic-bezier(.3,.6,.4,1)', fill: 'forwards' });
    q('sedge').animate([{ top: '90%', opacity: 1 }, { top: '8%', opacity: 1, offset: 0.92 }, { top: '6%', opacity: 0 }], { duration: ms, easing: 'cubic-bezier(.3,.6,.4,1)' });
    q('ped').animate([{ transform: 'translate(-50%,-50%) rotateX(76deg) scale(1.18)' }, { transform: 'translate(-50%,-50%) rotateX(76deg) scale(1)' }], { duration: ms + 80, easing: 'ease-out' });
    return wait(ms);
  }
  // 換項目：干擾 0.08 → 縮成一條光 0.11 → 光柱一閃＋新物體列印出現
  async function step(dir) {
    if (busy) return;
    const my = ++token;
    busy = true;
    sfx.move();
    obj.getAnimations().forEach((a) => a.cancel());
    const ch = q(dir > 0 ? 'cr' : 'cl');
    ch.classList.remove('hit'); void ch.offsetWidth; ch.classList.add('hit');
    obj.classList.add('glitch'); await wait(80); obj.classList.remove('glitch');
    await anim(obj, [{ transform: 'scale(1,1)', filter: 'brightness(1)' }, { transform: 'scale(1.06,.02)', filter: 'brightness(2.4)' }], 110, 'ease-in');
    idx = wrap(idx + dir);
    obj.getAnimations().forEach((a) => a.cancel());
    fill();
    const ht = q('ht'); ht.classList.remove('swap'); void ht.offsetWidth; ht.classList.add('swap');
    q('beam').animate([{ opacity: 0 }, { opacity: 0.9, offset: 0.2 }, { opacity: 0 }], { duration: 280, easing: 'ease-out' });
    busy = false;
    await reveal();
    if (my === token) obj.getAnimations().forEach((a) => a.cancel());
  }
  async function boot() {
    busy = true;
    const rest = ['hl', 'hr', 'ht', 'hticks', 'cl', 'cr', 'henter'].map(q);
    rest.forEach((e) => { e.style.opacity = 0; });
    obj.style.opacity = 0; q('floor').style.opacity = 0; q('ped').style.opacity = 0;
    await wait(120);
    q('floor').style.transition = 'opacity 300ms'; q('floor').style.opacity = 1;
    await wait(160);
    q('ped').style.opacity = 1;
    q('ped').animate([{ transform: 'translate(-50%,-50%) rotateX(76deg) scale(.1)' }, { transform: 'translate(-50%,-50%) rotateX(76deg) scale(1.1)', offset: 0.7 }, { transform: 'translate(-50%,-50%) rotateX(76deg) scale(1)' }], { duration: 260, easing: 'ease-out' });
    await wait(180);
    q('beam').animate([{ opacity: 0 }, { opacity: 1, offset: 0.3 }, { opacity: 0 }], { duration: 420, easing: 'ease-out' });
    obj.style.opacity = 1;
    await reveal(320);
    obj.getAnimations().forEach((a) => a.cancel());
    rest.forEach((e) => { e.style.transition = 'opacity 220ms'; e.style.opacity = ''; });
    await wait(220);
    busy = false;
  }
  // 進入：干擾一下 → 鏡頭衝進投影物（約 0.4 秒）→ 白一下 → 下一層
  async function enter() {
    if (busy) return;
    const c = ITEMS[idx];
    if (c.soon) {
      sfx.back();
      busy = true;
      await anim(obj, [{ transform: 'translateX(0)' }, { transform: 'translateX(-6px)' }, { transform: 'translateX(6px)' }, { transform: 'translateX(0)' }], 200);
      obj.getAnimations().forEach((a) => a.cancel());
      busy = false;
      toast('影片還在規劃中');
      return;
    }
    sfx.select();
    busy = true;
    obj.classList.add('glitch'); await wait(70); obj.classList.remove('glitch');
    ['hl', 'hr', 'ht', 'hticks', 'cl', 'cr', 'floor', 'ped', 'henter'].forEach((id) => anim(q(id), [{ opacity: 1 }, { opacity: 0 }], 160));
    obj.style.transformOrigin = `${c.dive[0]}% ${c.dive[1]}%`;
    anim(q('wo'), [{ opacity: 0 }, { opacity: 0, offset: 0.6 }, { opacity: 0.9 }], 380, 'ease-in');
    await anim(obj, [{ transform: 'scale(1)', filter: 'brightness(1)' }, { transform: 'scale(7)', filter: 'brightness(1.8)' }], 380, 'cubic-bezier(.55,0,.8,.4)');
    sessionStorage.setItem('mypocket.flash', '1');
    go(c.id === 'gba' ? 'games' : c.id);
  }

  // ---- 手勢 ----
  const hs = q('hs');
  let sx = 0, sy = 0, st = 0, tracking = false;
  hs.addEventListener('pointerdown', (e) => { tracking = true; sx = e.clientX; sy = e.clientY; st = Date.now(); });
  hs.addEventListener('pointerup', (e) => {
    if (!tracking) return;
    tracking = false;
    const dx = e.clientX - sx, dy = e.clientY - sy;
    if (Math.abs(dx) > 40 && Math.abs(dx) > Math.abs(dy) * 1.2 && Date.now() - st < 1500) step(dx < 0 ? 1 : -1);
  });
  hs.addEventListener('pointercancel', () => { tracking = false; });
  obj.addEventListener('click', enter);
  q('henter').addEventListener('click', enter);
  q('hl').addEventListener('click', () => step(-1));
  q('hr').addEventListener('click', () => step(1));
  const onKey = (e) => {
    if (e.target.closest('input, textarea') || !document.getElementById('sheet').hidden) return;
    if (e.key === 'ArrowLeft') { e.preventDefault(); step(-1); }
    else if (e.key === 'ArrowRight') { e.preventDefault(); step(1); }
    else if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); enter(); }
  };
  document.addEventListener('keydown', onKey);
  // 手把：左右（十字鍵或搖桿）換項目、A（按鍵 0）進入
  let raf = 0; let lastPad = { l: false, r: false, a: false };
  const poll = () => {
    const pad = [...(navigator.getGamepads ? navigator.getGamepads() : [])].find(Boolean);
    if (pad) {
      const ax = pad.axes[0] || 0;
      const now = { l: !!pad.buttons[14]?.pressed || ax < -0.6, r: !!pad.buttons[15]?.pressed || ax > 0.6, a: !!pad.buttons[0]?.pressed };
      if (now.l && !lastPad.l) step(-1);
      if (now.r && !lastPad.r) step(1);
      if (now.a && !lastPad.a) enter();
      lastPad = now;
    }
    raf = requestAnimationFrame(poll);
  };
  raf = requestAnimationFrame(poll);
  const offLib = library.on(() => fill());
  const offPlayer = player.on((w) => { if (w === 'track' || w === 'state') { const s = q('ht')?.querySelector('.sub span'); if (s) s.textContent = ITEMS[idx].sub(); } });

  fill();
  if (first) boot();
  return () => {
    document.removeEventListener('keydown', onKey);
    cancelAnimationFrame(raf);
    offLib(); offPlayer();
  };
}
