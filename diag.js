// 遊戲的足跡：開到哪一步、有沒有正常離開、出了什麼錯。當機發生在手機上，沒有這個查不到原因。
// 只記步驟、遊戲代號和錯誤訊息（鑰匙遮掉），存在這台；口袋連上家裡時順手帶回去。
const KEY = 'mypocket.diag';
export const trail = () => { try { return JSON.parse(localStorage.getItem(KEY) || '[]'); } catch { return []; } };
export function note(what, extra = '') {
  try {
    const t = trail();
    t.push([Date.now(), what, String(extra).replace(/([?&#](k|t|hk)=)[^&\s"']+/g, '$1*').slice(0, 160)]);
    localStorage.setItem(KEY, JSON.stringify(t.slice(-80)));
  } catch { /* 記不下來不影響玩 */ }
}
