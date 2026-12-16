// 共用小工具：提示、對話框、換頁。
import { sfx } from './sfx.js?v=2612170032';

export const $ = (id) => document.getElementById(id);
export const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
export const pad2 = (n) => String(n).padStart(2, '0');
export const fmtTime = (s) => (isFinite(s) && s >= 0 ? `${Math.floor(s / 60)}:${pad2(Math.floor(s % 60))}` : '0:00');
export const wait = (ms) => new Promise((r) => setTimeout(r, ms));

let toastTimer;
export function toast(msg, isError = false) {
  const t = $('toast');
  t.textContent = msg;
  t.classList.toggle('err', isError);
  t.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.remove('show'), 2800);
  if (isError) sfx.error();
}

// 對話框：actions＝[{label, primary, value}]，回傳選到的 value（點背景＝null）
export function ask(title, body, actions) {
  return new Promise((resolve) => {
    const sheet = $('sheet');
    const bd = $('backdrop');
    sheet.innerHTML = `<h3>${esc(title)}</h3><p>${body}</p><div class="acts">${actions.map((a, i) =>
      `<button class="btn${a.primary ? ' primary' : ''}" data-i="${i}" type="button">${esc(a.label)}</button>`).join('')}</div>`;
    sheet.hidden = false;
    bd.hidden = false;
    const done = (v) => {
      sheet.hidden = true;
      bd.hidden = true;
      bd.onclick = null;
      document.removeEventListener('keydown', onKey, true);
      resolve(v);
    };
    const onKey = (e) => { if (e.key === 'Escape') { e.stopPropagation(); done(null); } };
    document.addEventListener('keydown', onKey, true);
    bd.onclick = () => done(null);
    sheet.querySelectorAll('button').forEach((b) => { b.onclick = () => { sfx.select(); done(actions[+b.dataset.i].value); }; });
    sheet.querySelector('button.primary, button')?.focus();
  });
}

// 網址的 # 部分：v＝畫面；k、hk＝入口鑰匙（網址上有就留著，加入主畫面才帶得走）
export function hashParams() { return new URLSearchParams(location.hash.slice(1)); }
export function go(view, replace = false) {
  const h = hashParams();
  if (view === 'home') h.delete('v'); else h.set('v', view);
  const s = h.toString();
  const url = `${location.pathname}${location.search}${s ? `#${s}` : '#'}`;
  if (replace) { history.replaceState(null, '', url); window.dispatchEvent(new HashChangeEvent('hashchange')); }
  else location.hash = s || 'v=home';
}
