// 掌機畫面不是網頁：雙擊、兩指不能把畫面放大（iOS Safari 不理 user-scalable=no，要自己擋）。
// 只擋「緊接著同一處的第二下」的預設動作；pointerup 早就送出去了，連點翻頁照常。按鈕、輸入框不動。
let at = 0, x = 0, y = 0;
document.addEventListener('touchend', (e) => {
  const t = e.changedTouches[0];
  const again = e.timeStamp - at < 400 && Math.hypot(t.clientX - x, t.clientY - y) < 60;
  at = e.timeStamp; x = t.clientX; y = t.clientY;
  if (again && e.cancelable && !e.target.closest('button, a, input, select, textarea, label')) e.preventDefault();
}, { passive: false });
for (const ev of ['gesturestart', 'gesturechange', 'dblclick']) document.addEventListener(ev, (e) => e.preventDefault(), { passive: false });
