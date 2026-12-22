// 介面提示音：全部用 Web Audio 即時合成，沒有外部音檔（寫法照 SmartHome 門面）。
// 音樂播放用的是 <audio>，不走這裡；這裡的聲音環境閒置 2 秒就暫停，不跟背景音樂搶。
const STORE = 'mypocket.sound';
let ctx = null;
let idle = null;
let enabled = localStorage.getItem(STORE) !== 'off';

function ac() {
  if (!ctx) {
    const C = window.AudioContext || window.webkitAudioContext;
    if (!C) return null;
    ctx = new C();
  }
  if (ctx.state === 'suspended') ctx.resume();
  clearTimeout(idle);
  idle = setTimeout(() => { if (ctx && ctx.state === 'running') ctx.suspend(); }, 2000);
  return ctx;
}

function tone(freq, start, dur, { type = 'square', gain = 0.035, to = null } = {}) {
  const a = ac();
  if (!a) return;
  const t0 = a.currentTime + start;
  const osc = a.createOscillator();
  const g = a.createGain();
  const lp = a.createBiquadFilter();
  lp.type = 'lowpass';
  lp.frequency.value = 3200;
  osc.type = type;
  osc.frequency.setValueAtTime(freq, t0);
  if (to) osc.frequency.exponentialRampToValueAtTime(to, t0 + dur);
  g.gain.setValueAtTime(0.0001, t0);
  g.gain.exponentialRampToValueAtTime(gain, t0 + 0.006);
  g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
  osc.connect(lp).connect(g).connect(a.destination);
  osc.start(t0);
  osc.stop(t0 + dur + 0.02);
}

export const sfx = {
  get enabled() { return enabled; },
  setEnabled(on) {
    enabled = on;
    localStorage.setItem(STORE, on ? 'on' : 'off');
    if (on) this.select();
  },
  move() { if (enabled) tone(2400, 0, 0.035, { gain: 0.018 }); },
  select() {
    if (!enabled) return;
    tone(1180, 0, 0.05);
    tone(1770, 0.045, 0.08);
  },
  back() { if (enabled) tone(900, 0, 0.09, { to: 520 }); },
  error() {
    if (!enabled) return;
    tone(150, 0, 0.16, { type: 'sawtooth', gain: 0.04 });
    tone(150, 0.2, 0.16, { type: 'sawtooth', gain: 0.04 });
  },
  done() { // 家電收到指令
    if (!enabled) return;
    tone(880, 0, 0.06, { type: 'triangle', gain: 0.05 });
    tone(1320, 0.07, 0.12, { type: 'triangle', gain: 0.05 });
  },
  launch() {
    if (!enabled) return;
    tone(440, 0, 0.12, { type: 'triangle', gain: 0.05, to: 880 });
    tone(1320, 0.12, 0.25, { type: 'triangle', gain: 0.045, to: 1760 });
  },
};
