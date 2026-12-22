// 所有圖示：自己畫的向量圖，跟著字色走。上半是操作鍵（線條），下半是首頁的六顆（實心）。
const line = (body, w = 2) => `<svg class="ic" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="${w}" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${body}</svg>`;
const solid = (body) => `<svg class="ic" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">${body}</svg>`;

const LOOP = '<path d="M4 12v-2a3 3 0 0 1 3-3h13M17 4l3 3-3 3M20 12v2a3 3 0 0 1-3 3H4M7 20l-3-3 3-3"/>';
const HEART = 'M12 20.3C5.6 15.9 3 12.7 3 9.2 3 6.5 5.1 4.5 7.6 4.5c1.8 0 3.4 1 4.4 2.7 1-1.7 2.6-2.7 4.4-2.7 2.5 0 4.6 2 4.6 4.7 0 3.5-2.6 6.7-9 11.1z';
export const ICON = {
  back: line('<path d="M14.5 5 7.5 12l7 7"/>', 2.6),
  close: line('<path d="M6 6l12 12M18 6 6 18"/>', 2.4),
  more: solid('<circle cx="5.5" cy="12" r="1.9"/><circle cx="12" cy="12" r="1.9"/><circle cx="18.5" cy="12" r="1.9"/>'),
  play: solid('<path d="M7.5 4.6c0-.9 1-1.4 1.7-.9l10 7.4c.6.4.6 1.4 0 1.8l-10 7.4c-.7.5-1.7 0-1.7-.9z"/>'),
  pause: solid('<rect x="6" y="4.5" width="4.2" height="15" rx="1"/><rect x="13.8" y="4.5" width="4.2" height="15" rx="1"/>'),
  next: solid('<path d="M4.5 5.8c0-.8.9-1.2 1.5-.8l8.6 6.2c.5.4.5 1.2 0 1.6L6 19c-.6.4-1.5 0-1.5-.8z"/><rect x="16.4" y="4.8" width="3.2" height="14.4" rx=".9"/>'),
  prev: solid('<path d="M19.5 5.8c0-.8-.9-1.2-1.5-.8l-8.6 6.2c-.5.4-.5 1.2 0 1.6L18 19c.6.4 1.5 0 1.5-.8z"/><rect x="4.4" y="4.8" width="3.2" height="14.4" rx=".9"/>'),
  all: line(LOOP),
  one: line(`${LOOP}<path d="M11 10.5l1.5-1v5"/>`),
  shuffle: line('<path d="M3 7h3.5c5 0 6 10 11 10H20M3 17h3.5c5 0 6-10 11-10H20M17 4l3 3-3 3M17 14l3 3-3 3"/>'),
  heart: line(`<path d="${HEART}"/>`),
  hearted: solid(`<path d="${HEART}"/>`),
  queue: line('<path d="M4 6h11M4 11h11M4 16h6M17 12.5v7.2l5-3.6z"/>'),
  tracks: line('<path d="M9 6.5h11M9 12h11M9 17.5h11M4.5 6.5h.01M4.5 12h.01M4.5 17.5h.01"/>', 2.3),
  house: line('<path d="M4 11.3 12 4.6l8 6.7M6.2 9.7v9.7h11.6V9.7M10 19.4v-5h4v5"/>'),
  radar: line('<circle cx="12" cy="12" r="8.7"/><circle cx="12" cy="12" r="4.1"/><path d="M12 12l5.9-5.9M7.2 8.4h.01"/>', 1.9),
  disc: line('<circle cx="12" cy="12" r="8.7"/><circle cx="12" cy="12" r="2.6"/><path d="M6.4 11.2A5.7 5.7 0 0 1 11 6.4"/>', 1.9),
  person: line('<circle cx="12" cy="8" r="3.9"/><path d="M4.6 20c.7-4 3.6-6 7.4-6s6.7 2 7.4 6"/>'),
  search: line('<circle cx="10.6" cy="10.6" r="6.3"/><path d="M15.3 15.3 20 20"/>', 2.2),
  add: line('<path d="M12 5v14M5 12h14"/>', 2.3),
  later: line('<path d="M4 6h16M4 11h16M4 16h7M17.5 13.5v7M14 17h7"/>'),
  soon: line('<path d="M4 16h9M4 20h16M4 12h5M13.5 3.5v8.5l6.5-4.250z"/>'),
  sort: line('<path d="M5 7h14M8 12h8M10.5 17h3"/>', 2.2),
  back10: line('<path d="M4.2 12.2a7.9 7.9 0 1 0 2.6-5.9M7.3 2.7v4h4"/><text x="12.2" y="15.6" text-anchor="middle" font-size="8" font-weight="700" fill="currentColor" stroke="none">10</text>', 1.9),
  fwd10: line('<path d="M19.8 12.2a7.9 7.9 0 1 1-2.6-5.9M16.7 2.7v4h-4"/><text x="11.8" y="15.6" text-anchor="middle" font-size="8" font-weight="700" fill="currentColor" stroke="none">10</text>', 1.9),
  full: line('<path d="M9 4H4v5M15 4h5v5M9 20H4v-5M15 20h5v-5"/>'),
  trash: line('<path d="M5 7h14M10 4h4M7 7l.8 12.5h8.4L17 7"/>'),
  pen: line('<path d="M5 19l1-4L16 5l3 3L9 18z"/>'),
  moon: solid('<path d="M20 14.6A8.6 8.6 0 0 1 9.4 4 8.6 8.6 0 1 0 20 14.6z"/>'),
  flame: solid('<path d="M12.6 2.5c.8 3.6-3.8 5.3-3.8 9.2 0 1 .4 1.8 1 2.4-1.5-.2-2.7-1.5-2.9-3.3C5 12.5 4.4 14.3 4.4 15.8 4.4 19.3 7.8 21.7 12 21.7s7.6-2.5 7.6-6.3c0-5.2-5.3-7.3-7-12.9z"/>'),
  spark: solid('<path d="M12 2.5l2.2 7.3 7.3 2.2-7.3 2.2L12 21.5l-2.2-7.3L2.5 12l7.3-2.2z"/>'),
};

// ---------- 首頁六顆（64×64，--cut＝挖空的顏色）----------
const app = (body) => `<svg class="ai" viewBox="0 0 64 64" aria-hidden="true">${body}</svg>`;
const cut = 'fill="var(--cut)"';
const etch = (d, w = 2.2) => `<path d="${d}" fill="none" stroke="var(--cut)" stroke-width="${w}" stroke-linecap="round" stroke-linejoin="round"/>`;
const gear = (() => {
  const n = 8, p = [];
  for (let i = 0; i < n; i++) {
    const c = (i / n) * Math.PI * 2;
    for (const [da, r] of [[-0.235, 18.8], [-0.15, 24.4], [0.15, 24.4], [0.235, 18.8]]) p.push(`${(32 + Math.sin(c + da) * r).toFixed(2)} ${(32 - Math.cos(c + da) * r).toFixed(2)}`);
  }
  return `M${p.join('L')}Z`;
})();
export const APP = {
  // 橫式掌機：左十字鍵、中間螢幕、右兩顆
  games: app(`<path d="M10.5 20.5C13 18 16.5 17.5 20.5 17.5h23c4 0 7.5.5 10 3C57.3 22.8 60 27 60 32.6 60 40.7 56.9 47 51.2 47c-3 0-5-1.5-8-1.5H20.8c-3 0-5 1.5-8 1.5C7.1 47 4 40.7 4 32.6 4 27 6.7 22.8 10.5 20.5z"/>
    <rect x="19" y="22" width="26" height="18.5" rx="2.2" ${cut}/><rect x="21.6" y="24.6" width="20.8" height="13.3" rx=".8" opacity=".42"/>
    <path d="M10.2 26.8h3.3v3.4h3.4v3.3h-3.4v3.4h-3.3v-3.4H6.8v-3.3h3.4z" ${cut}/><circle cx="55.3" cy="29.3" r="2.3" ${cut}/><circle cx="50" cy="33.6" r="2.3" ${cut}/>`),
  // 黑膠（播歌時會轉）
  music: app(`<g class="spin"><circle cx="32" cy="32" r="25.5"/>
    <g fill="none" stroke="var(--cut)" stroke-width="1.7" stroke-linecap="round"><path d="M32 11.3A20.7 20.7 0 0 1 52.7 32M32 52.7A20.7 20.7 0 0 1 11.3 32"/><path d="M32 15.7A16.3 16.3 0 0 1 48.3 32M32 48.3A16.3 16.3 0 0 1 15.7 32"/></g>
    <circle cx="32" cy="32" r="11" ${cut}/><circle cx="32" cy="32" r="8.3"/><circle cx="32" cy="32" r="2.3" ${cut}/></g>`),
  // 攤開的書
  books: app(`<path d="M30.7 18.3C25.6 14.3 17.5 12.9 8.3 14.1a2.5 2.5 0 0 0-2.2 2.5v28.7c0 1.5 1.3 2.6 2.8 2.4 8.4-.9 16.2.3 21.8 4.3z"/><path d="M33.3 18.3c5.1-4 13.2-5.4 22.4-4.2a2.5 2.5 0 0 1 2.2 2.5v28.7c0 1.5-1.3 2.6-2.8 2.4-8.4-.9-16.2.3-21.8 4.3z" opacity=".8"/>
    ${etch('M12.5 22.3c4.9-.3 9.2.4 12.4 1.9M12.5 29.2c4.9-.3 9.2.4 12.4 1.9M12.5 36.1c4.9-.3 9.2.4 12.4 1.9')}${etch('M51.5 22.3c-4.9-.3-9.2.4-12.4 1.9M51.5 29.2c-4.9-.3-9.2.4-12.4 1.9')}`),
  // 串流平台那種播放標
  videos: app(`<rect x="5" y="13" width="54" height="38" rx="10.5"/><path d="M26.7 23.9c0-1.2 1.3-1.9 2.3-1.3l12.6 8.1c.9.6.9 2 0 2.6L29 41.4c-1 .6-2.3-.1-2.3-1.3z" ${cut}/>`),
  // 屋子＋訊號
  base: app(`<path d="M29.6 9.3a3.7 3.7 0 0 1 4.8 0l22.1 18.6c1.9 1.6.8 4.7-1.7 4.7H52v18.2a3.5 3.5 0 0 1-3.5 3.5h-33a3.5 3.5 0 0 1-3.5-3.5V32.6H9.2c-2.5 0-3.6-3.1-1.7-4.7z"/>
    <circle cx="32" cy="45.2" r="3.2" ${cut}/>${etch('M25.2 38.4a9.6 9.6 0 0 1 13.6 0M19.9 33.1a17.1 17.1 0 0 1 24.2 0', 3.5)}`),
  // 齒輪
  settings: app(`<path d="${gear}" stroke="currentColor" stroke-width="3" stroke-linejoin="round"/><circle cx="32" cy="32" r="8.8" ${cut}/>`),
};
