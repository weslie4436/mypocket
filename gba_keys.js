// 每款遊戲怎麼用一根拇指玩：類型（one_hand.js 的 TYPES）＋弧線上放哪幾顆＋每顆鍵在這款遊戲裡叫什麼。
// 用卡帶裡的代碼認遊戲（ROM 標頭 0xAC 起四個字），改檔名、換翻譯版本都對得上。
// 鍵的意思是在模擬器裡一顆一顆按過、看畫面得到的。沒列到的遊戲用 OTHER，再到選單的「換按鍵」自己調。
// 代碼是哪一款：不寫在公開庫，對照表在家裡那邊的 cairn/REVIEW-2026-12-22.md。
import { TYPES } from './one_hand.js?v=2612222207';

export const KEYS = { a: 'A', b: 'B', l: 'L', r: 'R', select: 'SELECT', start: 'START', up: '↑', down: '↓', left: '←', right: '→', ff: '快轉' };

// arc：照順手的程度排（START 永遠放最遠的那一頭）。動作遊戲「點」是 B，選單裡的確定是 A，所以弧線上一定留一顆 A
// lock：長押會鎖住，hold＝一直按著、turbo＝自動連發；locked＝鎖住時在做什麼
// words：手勢的說法和鍵名不一樣時才寫（同一顆 B，點是「揮劍」、按住是「蓄力」）
const SRW = { type: 'grid', arc: ['b', 'ff', 'r', 'start'], names: { a: '確定', b: '取消', r: '換下一台' } };
const GAMES = {
  A2CJ: { type: 'side', arc: ['l', 'r', 'a', 'select', 'start'], names: { a: '跳、確定', b: '攻擊', l: '後撤步', r: '魂能力', select: '地圖' }, words: { up: '跳，甩越長跳越高' } },
  B6JJ: SRW,
  B2RJ: { ...SRW, arc: ['b', 'ff', 'r', 'select', 'start'], names: { ...SRW.names, select: '全圖' } },
  A9TJ: { type: 'grid', arc: ['b', 'ff', 'start'], names: { a: '確定、指令', b: '取消' } },
  BZMP: { type: 'top', arc: ['a', 'l', 'start'], lock: { a: 'hold' }, locked: { a: '一直舉盾' }, names: { a: '盾、道具', b: '揮劍', r: '翻滾、舉起', l: '碎片' }, words: { hold: '蓄力' } },
  AZCE: { type: 'side', p: { flick: { up: 'a', left: 'l', right: 'l' }, hold: 'b' }, arc: ['b', 'r', 'a', 'start'], lock: { b: 'hold' }, locked: { b: '一直集氣' }, names: { a: '跳、確定', b: '射擊', l: '衝刺', r: '副武器' }, words: { hold: '集氣', b: '集氣' } },
  BSME: { type: 'side', arc: ['b', 'r', 'a', 'start'], lock: { b: 'turbo' }, names: { a: '跳、確定', b: '射擊', r: '手榴彈' }, words: { b: '連射' } },
  BDVJ: { type: 'side', arc: ['l', 'a', 'select', 'start'], names: { a: '跳、確定', b: '攻擊', l: '必殺', select: '道具' } },
  ALFJ: { type: 'top', p: { tap: 'a', flick: null, hold: 'b' }, arc: ['b', 'l', 'start'], names: { a: '出拳', b: '氣功', l: '換招' } },
  AZJJ: { type: 'side', p: { lock: false, keep: 120, flick: { up: 'up' }, hold: 'r' }, arc: ['a', 'r', 'start'], lock: { r: 'hold' }, locked: { r: '一直集氣' }, names: { a: '重攻擊', b: '輕攻擊', r: '集氣', up: '跳' } },
  BRIJ: { type: 'beat', arc: ['b', 'right', 'start'], names: { a: '碰到就打' } },
};
const OTHER = { type: 'walk', p: { ways: 8 }, arc: ['b', 'r', 'l', 'select', 'start'], names: {} };

// 手勢可以自己換的項目：存在設定（mine）裡的欄位、名稱
export function gestures(code, mine = {}) {
  const g = GAMES[code] || OTHER, p = { ...TYPES[g.type], ...g.p }, list = [['tap', '點']];
  if (g.type === 'beat') return list;
  if ((mine.move || p.move) !== 'step') list.push(...(g.type === 'side' ? [['up', '往上甩'], ['side', '往旁邊甩']] : [['any', '快速一滑']]));
  return [...list, ['hold', '按住不動']];
}

// 遊戲的預設＋他自己改過的 → 引擎要的設定、弧線、畫面上的字
export function keysFor(code, mine = {}) {
  const g = GAMES[code] || OTHER, base = { ...TYPES[g.type], ...g.p }, p = { ...base }, names = g.names || {}, words = g.words || {};
  if (mine.move && g.type !== 'beat') p.move = mine.move;
  if (mine.tap !== undefined) p.tap = mine.tap;
  if (mine.hold !== undefined) p.hold = mine.hold;
  const f = { ...(base.flick || {}) };
  if (mine.up !== undefined) f.up = mine.up;
  if (mine.side !== undefined) f.left = f.right = mine.side;
  if (mine.any !== undefined) f.any = mine.any;
  for (const k in f) if (!f[k]) delete f[k];
  p.flick = Object.keys(f).length ? f : null;
  const arc = (mine.arc || g.arc.map((k) => ({ k, lock: g.lock?.[k] || '' }))).map((x) => ({
    ...x, name: (x.lock && words[x.k]) || names[x.k] || '',
    locked: !x.lock ? '' : (x.lock === g.lock?.[x.k] && g.locked?.[x.k]) || (x.lock === 'turbo' ? '自動連發' : '一直按著') }));
  const say = (k, w) => (w && words[w] && k === (w === 'hold' ? base.hold : base.flick?.[w]) ? words[w] : names[k] || '');
  const walk = p.move === 'step' ? '一格一格走' : p.move === 'none' ? '' : p.lock ? '走，推到底自動跑' : '走';
  // 說明：[手勢, 按哪顆, 在這款遊戲裡是什麼]
  const legend = [['拖', '', walk], ['點', p.tap, say(p.tap)], ['往上甩', p.flick?.up, say(p.flick?.up, 'up')], ['橫甩', p.flick?.left, say(p.flick?.left)],
    ['快滑', p.move === 'step' ? '' : p.flick?.any, say(p.flick?.any)], ['按住', p.hold, say(p.hold, 'hold')]].filter(([, k, t]) => k || t);
  return { known: !!GAMES[code], type: g.type, move: p.move, p, arc, names, legend, now: { tap: p.tap, up: p.flick?.up || null, side: p.flick?.left || null, any: p.flick?.any || null, hold: p.hold || null } };
}

// 卡帶代碼
export async function codeOf(rom) {
  const b = new Uint8Array(await rom.slice(0xac, 0xb0).arrayBuffer());
  return String.fromCharCode(...b).replace(/[^\w]/g, '');
}
