// 共用小工具：提示、從下面出來的面板（對話框、選單、接下來都用它）、長按、換頁。
import { sfx } from './sfx.js?v=2612230933';

export const $ = (id) => document.getElementById(id);
export const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
export const pad2 = (n) => String(n).padStart(2, '0');
export const mod = (a, n) => ((a % n) + n) % n;
export const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
export const fmtTime = (s) => (isFinite(s) && s >= 0 ? `${Math.floor(s / 60)}:${pad2(Math.floor(s % 60))}` : '0:00');
export const wait = (ms) => new Promise((r) => setTimeout(r, ms));

let toastTimer;
export function toast(msg, isError = false) {
  const t = $('toast');
  t.textContent = msg;
  t.classList.toggle('err', isError);
  t.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.remove('show'), 2600);
  if (isError) sfx.error();
}

// ---------- 從下面出來的面板：同時只有一張；點背景、往下拉、返回鍵都能收 ----------
let closing = null;
export const sheetOpen = () => !!closing;
export const closeSheet = () => closing?.(null);
export function sheet(html, { cls = '' } = {}) {
  closing?.(null);
  const s = $('sheet'), bd = $('backdrop');
  const born = performance.now();
  s.className = `sheet ${cls}`;
  s.innerHTML = `<i class="grab"></i>${html}`;
  s.hidden = false;
  bd.hidden = false;
  s.scrollTop = 0;
  s.animate([{ transform: 'translateY(36px)', opacity: 0 }, { transform: 'none', opacity: 1 }], { duration: 170, easing: 'cubic-bezier(.2,.8,.3,1)' });
  let resolve;
  const done = new Promise((r) => { resolve = r; });
  const onKey = (e) => { if (e.key === 'Escape') { e.stopPropagation(); close(null); } };
  function close(v = null) {
    if (closing !== close) return;
    closing = null;
    s.hidden = true;
    bd.hidden = true;
    s.innerHTML = '';
    s.style.transform = '';
    document.removeEventListener('keydown', onKey, true);
    resolve(v);
  }
  closing = close;
  document.addEventListener('keydown', onKey, true);
  bd.onclick = () => { if (performance.now() - born > 300) { sfx.back(); close(null); } }; // 長按叫出來的，放開那一下不算點背景
  // 抓著上緣往下拉就收起來
  const grab = s.querySelector('.grab');
  let y0 = null;
  grab.onpointerdown = (e) => { y0 = e.clientY; grab.setPointerCapture(e.pointerId); };
  grab.onpointermove = (e) => { if (y0 != null) s.style.transform = `translateY(${Math.max(0, e.clientY - y0)}px)`; };
  grab.onpointerup = grab.onpointercancel = (e) => {
    if (y0 == null) return;
    const dy = e.clientY - y0;
    y0 = null;
    if (dy > 60 || (e.type === 'pointerup' && Math.abs(dy) < 4)) { sfx.back(); close(null); } else s.style.transform = '';
  };
  return { el: s, close, done };
}

// 對話框：actions＝[{label, primary, value}]，回傳選到的 value（點背景＝null）
export function ask(title, body, actions) {
  const p = sheet(`<h3>${esc(title)}</h3><p>${body}</p><div class="acts">${actions.map((a, i) =>
    `<button class="btn${a.primary ? ' primary' : ''}" data-i="${i}" type="button">${esc(a.label)}</button>`).join('')}</div>`);
  p.el.querySelectorAll('[data-i]').forEach((b) => { b.onclick = () => { sfx.select(); p.close(actions[+b.dataset.i].value); }; });
  return p.done;
}

// 選單：items＝[{label, value, icon, on, danger}]（空的會略過），回傳選到的 value
export function menu(head, items) {
  const list = items.filter(Boolean);
  const p = sheet(`${head ? `<div class="mn-h">${head}</div>` : ''}<div class="mn">${list.map((a, i) =>
    `<button class="${a.on ? 'on' : ''}${a.danger ? ' danger' : ''}" data-i="${i}" type="button">${a.icon || ''}<span>${esc(a.label)}</span></button>`).join('')}</div>`, { cls: 'menu' });
  p.el.querySelectorAll('[data-i]').forEach((b) => { b.onclick = () => { sfx.select(); p.close(list[+b.dataset.i].value); }; });
  return p.done;
}

// 輸入一行字（歌單名稱）。鍵盤出來時面板跟著往上讓（--kb）
export function askText(title, value, okLabel = '好') {
  const p = sheet(`<h3>${esc(title)}</h3><input class="search" id="txt" type="text" maxlength="40" autocomplete="off" enterkeyhint="done" value="${esc(value)}">
    <div class="acts"><button class="btn primary" type="button">${esc(okLabel)}</button></div>`);
  const input = p.el.querySelector('#txt');
  const ok = () => { const v = input.value.trim(); if (v) { sfx.select(); p.close(v); } else input.focus(); };
  p.el.querySelector('.btn').onclick = ok;
  input.onkeydown = (e) => { if (e.key === 'Enter') { e.preventDefault(); ok(); } };
  input.focus();
  input.select();
  return p.done;
}
const vv = window.visualViewport;
vv?.addEventListener('resize', () => document.documentElement.style.setProperty('--kb', `${Math.max(0, Math.round(window.innerHeight - vv.height))}px`));

// 長按：按住不動 0.45 秒。放開那一下不算點
export function onHold(root, sel, fn, ms = 450) {
  let t = 0, x = 0, y = 0, fired = false;
  const stop = () => clearTimeout(t);
  root.addEventListener('pointerdown', (e) => {
    const el = e.target.closest(sel);
    fired = false;
    stop();
    if (!el) return;
    x = e.clientX; y = e.clientY;
    t = setTimeout(() => { fired = true; fn(el); }, ms);
  });
  root.addEventListener('pointermove', (e) => { if (Math.hypot(e.clientX - x, e.clientY - y) > 9) stop(); });
  for (const ev of ['pointerup', 'pointercancel', 'scroll']) root.addEventListener(ev, stop, true);
  root.addEventListener('click', (e) => { if (fired) { fired = false; e.stopPropagation(); e.preventDefault(); } }, true);
  root.addEventListener('contextmenu', (e) => { if (e.target.closest(sel)) e.preventDefault(); });
}

// ---------- 換頁 ----------
// 網址的 # 部分：v＝畫面，其他是那一頁自己的（r＝哪張唱片、b＝哪本書…）；k、hk＝入口鑰匙（網址上有就留著，加入主畫面才帶得走）。
// 每換一頁記一筆歷史，所以左下角的返回和 iPhone 從左緣滑回來走的是同一條路。
let onNav = () => {};
export const setNav = (fn) => { onNav = fn; };
export function hashParams() { return new URLSearchParams(location.hash.slice(1)); }
export function urlFor(view, params = {}) {
  const old = hashParams(), h = new URLSearchParams();
  for (const k of ['k', 'hk']) if (old.get(k)) h.set(k, old.get(k));
  if (view !== 'home') h.set('v', view);
  for (const [k, v] of Object.entries(params)) if (v != null && v !== '') h.set(k, v);
  return `${location.pathname}${location.search}#${h}`;
}
// from＝從畫面上哪一塊長出來（首頁的圖示），給換頁動畫用
export function go(view, params = {}, { replace = false, from = null } = {}) {
  const d = history.state?.d || 0;
  if (replace) history.replaceState({ d }, '', urlFor(view, params));
  else history.pushState({ d: d + 1 }, '', urlFor(view, params));
  onNav({ from });
}
export function goBack(parent = 'home') {
  if (history.state?.d > 0) history.back(); else go(parent, {}, { replace: true });
}
