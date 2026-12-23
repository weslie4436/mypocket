// 首頁：像手機桌面，六顆圖示加名字，其他什麼都不放。圖示是自己畫的向量圖（icons.js）。
// 點下去：那一顆放大化成下一頁（app.js 的換頁），粒子跟著變形。
import { sfx } from './sfx.js?v=2612230933';
import { $, go } from './ui.js?v=2612230933';
import { player } from './player.js?v=2612230933';
import { particles } from './particles.js?v=2612230933';
import { APP } from './icons.js?v=2612230933';

export const ITEMS = [['music', '音樂'], ['videos', '影片'], ['games', 'GBA'], ['books', '電子書'], ['base', '基地'], ['settings', '設定']];
const COLS = 3;
const tile = '<svg class="tile" viewBox="0 0 76 76" aria-hidden="true"><path d="M13 1H75V63L63 75H1V13Z"/><path class="edge" d="M1 26V13L13 1H26M50 75H63L75 63V50"/></svg>';

export function mount(el, { first }) {
  el.innerHTML = `<div class="home"><div class="h-grid" id="hg">${ITEMS.map(([id, nm]) =>
    `<button class="h-app" data-id="${id}" type="button">${tile}<span class="h-ic">${APP[id]}</span><b>${nm}</b></button>`).join('')}</div></div>`;
  const grid = el.querySelector('#hg');
  const btns = [...grid.children];
  const open = (b) => {
    const r = b.querySelector('.tile').getBoundingClientRect();
    sfx.select();
    go(b.dataset.id, {}, { from: r });
    const v = $('sky').getBoundingClientRect();
    particles.burst(r.left - v.left + r.width / 2, r.top - v.top + r.height / 2, { n: 34, power: 210, up: 0.25, size: 2.8, life: 0.8 });
  };
  grid.addEventListener('click', (e) => { const b = e.target.closest('.h-app'); if (b) open(b); });
  const spin = () => btns[0].classList.toggle('playing', player.playing); // 播歌時音樂那張唱片會轉
  const off = player.on((w) => { if (w === 'state' || w === 'track') spin(); });
  spin();
  if (first) btns.forEach((b, i) => b.animate([{ opacity: 0, transform: 'translateY(14px) scale(.9)' }, { opacity: 1, transform: 'none' }], { duration: 300, delay: 120 + i * 45, easing: 'cubic-bezier(.2,.8,.3,1)', fill: 'backwards' }));

  particles.scene('land', (W, H) => {
    const v = $('sky').getBoundingClientRect(), g = grid.getBoundingClientRect(), top = g.top - v.top;
    return { x: W / 2, y: Math.max(H * 0.3, top * 0.66), r: Math.min(W * 0.62, top * 0.72), phi: 0.52, gain: 1, tint: 0.18, quiet: [-60, top - 6, W + 60, H + 60] };
  });

  // 鍵盤：方向鍵移動、Enter 進入
  const onKey = (e) => {
    if (e.target.closest('input') || !$('sheet').hidden) return;
    const d = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -COLS, ArrowDown: COLS }[e.key];
    if (!d) return;
    e.preventDefault();
    const i = btns.indexOf(document.activeElement), j = i < 0 ? 0 : i + d;
    if (btns[j]) { sfx.move(); btns[j].focus(); }
  };
  document.addEventListener('keydown', onKey);
  return () => { off(); document.removeEventListener('keydown', onKey); };
}
