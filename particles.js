// 動感粒子：整個口袋共用一張 WebGL 畫布，墊在所有畫面後面。
// 一池粒子、四種排法，換頁時每一顆自己飛過去：
//   land  首頁：等高線地形，慢慢轉，有一圈掃描波往外走
//   disc  音樂：轉動的唱盤，溝紋跟著鼓點起伏、往外漣漪；翻唱片時像刷碟一樣跟著轉
//   floor 遊戲、書、影片：流動的地板，翻封面時跟著往同一邊流
//   dust  清單、設定：漂浮的微塵，很淡
// 手指碰到的地方會把粒子推開。位置全部在顯示卡上算；閒著降到每秒 30 格，切到背景就停，跑不動會自己減量。
// 音樂的起伏讀家裡先算好的節拍（beat.js），不碰 <audio>。
import { beat } from './beat.js?v=2612222259';
import { player } from './player.js?v=2612222259';
import { covers } from './covers.js?v=2612222259';
import { clamp } from './ui.js?v=2612222259';

const STORE = 'mypocket.sky';
export const LEVELS = [['full', '完整'], ['lite', '精簡'], ['off', '關閉']];
const COUNT = { full: 8200, lite: 3200 };
const ID = { land: 0, disc: 1, floor: 2, dust: 3 };
const HIST = 32, HIST_STEP = 0.04; // 溝紋由內到外＝最近 1.3 秒的鼓點
const SPARKS = 320, SF = 7;

const VS = `precision highp float;
attribute vec4 a;            // 角度、半徑、兩個亂數
uniform vec2 uRes;
uniform float uDpr, uT, uTurn, uSpin, uFlow, uVel, uLevel, uEnv, uK, uPower, uTinted;
uniform vec4 uA, uB;         // 前後兩個場景：中心 x、y、半徑、俯角
uniform vec2 uAi, uBi;       // 前後兩個場景：代號、亮度
uniform vec4 uQuiet;         // 有字的範圍，裡面的粒子壓暗
uniform vec3 uTouch, uTint;
uniform float uHist[${HIST}];
varying vec3 vC;
const float TAU = 6.2831853;

float land(vec2 q) {
  float h = .5 + .31*sin(q.x*2.4 + .7)*cos(q.y*2.1 - .4) + .17*sin(q.x*4.3 - q.y*3.4 + 1.7) + .08*cos(q.x*7.1 + q.y*5.6 + .3);
  return h*(1. - smoothstep(.3, 1.03, length(q)));
}
vec2 place(float id, vec4 P, out float b, out float s) {
  float ang = a.x*TAU;
  vec3 p;
  s = 1.;
  if (id < .5) {
    vec2 q = vec2(cos(ang), sin(ang))*sqrt(a.y);
    bool line = a.w < .84;
    if (line) for (int i = 0; i < 2; i++) {      // 往最近的等高線靠過去
      float h = land(q);
      vec2 g = vec2(land(q + vec2(.01, 0.)) - h, land(q + vec2(0., .01)) - h)*100.;
      q += g*((floor(h*11.) + .5)/11. - h)/(dot(g, g) + .12);
    }
    float h = land(q), r = length(q), c = cos(uTurn), d = sin(uTurn);
    float ring = fract(uT*.12)*1.5, sw = exp(-pow((r - ring)*8., 2.))*(1. - smoothstep(.9, 1.45, ring));
    p = vec3(c*q.x - d*q.y, h*(.46 + uEnv*.05) + sw*.03, d*q.x + c*q.y);
    b = (line ? .30 + 1.0*h*h + .25*h : .13) + sw*.85 + uEnv*.3*h;
    b *= 1. - smoothstep(.9, 1.02, r);
    if (a.w > .968) {                            // 往上飄的
      float k = fract(a.z*7. + uT*(.03 + .045*a.x));
      p.y = k*1.05; b = .7*sin(k*3.1416); s = 1.15;
    }
  } else if (id < 1.5) {
    float r = sqrt(mix(.085, 1., a.y)), g = floor(r*38.);
    r = (g + .5 + (a.z - .5)*.2)/38.;            // 一圈一圈的溝紋
    float an = ang + uSpin, lab = step(r, .33);
    float e = uHist[int(clamp((r - .33)/.67, 0., .999)*${HIST}.)]*(1. - lab);
    float wob = .6 + .4*sin(an*6. + g*.9)*sin(an*2. - g*.31);
    p = vec3(cos(an)*r, e*wob*(.25 - .11*r), sin(an)*r);
    float hl = pow(abs(cos(an - .8)), 13.);      // 黑膠反光：兩道扇形，光不跟著轉
    b = .15 + .72*hl + e*(.55 + .6*wob) + lab*(.32 + uEnv*.7);
    b *= 1. - .55*smoothstep(.94, 1., r);
    s = 1. + e*.55;
    if (a.w > .974) {
      float k = fract(a.z*9. + uT*(.05 + .06*a.y));
      p.y = k*.8; b = (.18 + uLevel*.55 + uEnv*.4)*sin(k*3.1416); s = 1.2;
    }
  } else if (id < 2.5) {
    float row = floor(a.y*28.)/27.;              // 近 → 遠一排一排
    float z = mix(-.8, 2.7, row*row*.55 + row*.45);
    float x = (fract(a.x + uFlow*.24 + a.z*uVel*.012) - .5)*4.6;
    float y = .05*sin(x*3.1 + row*7. + uT*.6) + .035*sin(x*5.3 - row*11. - uT*.85);
    p = vec3(x, y*(1. + uEnv*1.6), z);
    b = (.36 + 7.*max(0., y) + min(abs(uVel)*.05, .5))*(1. - row*.7)*(1. - smoothstep(1.5, 2.25, abs(x)));
    s = 1. + min(abs(uVel)*.05, .6);
  } else {
    b = a.w < .3 ? (.16 + .5*a.z)*(.6 + .4*sin(uT*(.4 + a.z) + a.x*40.)) : 0.;
    s = .8 + a.z*1.1;
    return vec2(fract(a.x + uT*.006*(a.z - .5)), fract(a.y - uT*(.004 + .012*a.z)))*uRes*1.1 - uRes*.05;
  }
  float cs = cos(P.w), sn = sin(P.w), F = P.z*2.4;
  vec3 v = p*P.z;
  float Y = v.y*cs + v.z*sn, D = v.z*cs - v.y*sn, k = F/max(F*.3, F + D);
  b *= clamp(1.12 - .42*D/P.z, .12, 1.6);        // 遠的暗
  s *= k;
  return vec2(P.x + v.x*k, P.y - Y*k);
}
void main() {
  float b0, b1, s0, s1;
  vec2 p1 = place(uBi.x, uB, b1, s1), p = p1;
  float b = b1*uBi.y, s = s1;
  if (uK < 1.) {                                 // 換場景：各自錯開時間飛過去
    vec2 p0 = place(uAi.x, uA, b0, s0);
    float t = clamp(uK*1.7 - a.z*.7, 0., 1.);
    t = t*t*(3. - 2.*t);
    float fly = sin(t*3.1416);
    p = mix(p0, p1, t) + vec2(sin(a.x*40. + t*5.), cos(a.w*50. + t*4.))*fly*30.;
    b = mix(b0*uAi.y, b1*uBi.y, t)*(1. + fly*.8);
    s = mix(s0, s1, t);
  }
  vec2 d = p - uTouch.xy;
  float f = exp(-dot(d, d)/4600.)*uTouch.z;
  p += d/(length(d) + 1.)*f*26.;
  b *= 1. + f*1.3;
  vec2 q = max(uQuiet.xy - p, p - uQuiet.zw);
  b *= mix(.24, 1., smoothstep(-4., 30., max(q.x, q.y)));
  gl_PointSize = max(1., (1.2 + .95*a.z)*s*(1. + min(b, 1.6)*.4)*uDpr);
  gl_Position = b < .02 ? vec4(2., 2., 2., 1.) : vec4(p/uRes*vec2(2., -2.) + vec2(-1., 1.), 0., 1.);
  vec3 holo = mix(vec3(.30, .70, .90), vec3(.80, .97, 1.), clamp(b, 0., 1.));
  vC = mix(holo, uTint, uTinted*(.3 + .5*a.w))*b*uPower;
}`;
const FS = `precision mediump float;
varying vec3 vC;
void main() {
  vec2 c = gl_PointCoord - .5;
  float k = 1. - dot(c, c)*4.;
  if (k <= 0.) discard;
  vec3 o = vC*min(1., k*1.6);
  gl_FragColor = vec4(o, max(o.r, max(o.g, o.b))*.55);
}`;
const SVS = `precision highp float;
attribute vec4 p;            // 出生點、初速
attribute vec3 m;            // 出生時間、壽命、大小
uniform vec2 uRes;
uniform float uDpr, uT;
uniform vec3 uTint;
uniform float uTinted;
varying vec3 vC;
void main() {
  float age = uT - m.x, k = age/m.y;
  gl_PointSize = 1.;
  gl_Position = vec4(2., 2., 2., 1.);
  vC = vec3(0.);
  if (k < 0. || k >= 1.) return;
  vec2 s = p.xy + p.zw*(1. - exp(-age*3.))/3. + vec2(0., 34.*age*age);
  gl_PointSize = max(1., m.z*(1. - .5*k)*uDpr);
  gl_Position = vec4(s/uRes*vec2(2., -2.) + vec2(-1., 1.), 0., 1.);
  vC = mix(vec3(.82, .97, 1.), uTint, uTinted*.6)*(1. - k)*(1. - k)*1.25;
}`;

let level = localStorage.getItem(STORE) || (matchMedia('(prefers-reduced-motion: reduce)').matches ? 'off' : 'full');
let host = null, cv = null, gl = null, main = null, spark = null, seeds = null, sparkBuf = null;
let raf = 0, last = 0, t = 0, W = 0, H = 0, dpr = 1, count = 0, slow = 0, frames = 0, lastTouch = 0;
let layout = null;
const S = { a: { id: 0, g: 0, P: [0, 0, 1, 0.5] }, b: { id: 0, g: 0, P: [0, 0, 1, 0.5] }, goal: { g: 0, P: [0, 0, 1, 0.5] }, k: 1 };
const M = { turn: 0.6, turnV: 0, spin: 0, spinV: 0, flow: 0, vel: 0, power: 0 };
const touch = { x: 0, y: 0, z: 0, to: 0, px: 0 };
const tint = { now: [0.6, 0.9, 1], to: [0.6, 0.9, 1], k: 0, kTo: 0 };
const quiet = [0, 0, 0, 0];
const hist = new Float32Array(HIST);
const sparks = new Float32Array(SPARKS * SF).fill(-99);
let sparkAt = 0, sparkDirty = false;

function program(vs, fs) {
  const p = gl.createProgram();
  for (const [type, src] of [[gl.VERTEX_SHADER, vs], [gl.FRAGMENT_SHADER, fs]]) {
    const sh = gl.createShader(type);
    gl.shaderSource(sh, src);
    gl.compileShader(sh);
    if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS) && !gl.isContextLost()) throw new Error(gl.getShaderInfoLog(sh));
    gl.attachShader(p, sh);
  }
  gl.linkProgram(p);
  if (!gl.getProgramParameter(p, gl.LINK_STATUS) && !gl.isContextLost()) throw new Error(gl.getProgramInfoLog(p));
  const u = {};
  for (let i = 0; i < gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS); i++) { const n = gl.getActiveUniform(p, i).name.replace('[0]', ''); u[n] = gl.getUniformLocation(p, n); }
  return { p, u, at: (n) => gl.getAttribLocation(p, n) };
}
function boot() {
  gl = cv.getContext('webgl', { alpha: true, premultipliedAlpha: true, antialias: false, depth: false, stencil: false, powerPreference: 'low-power' });
  if (!gl) return false;
  main = program(VS, FS);
  spark = program(SVS, FS);
  const d = new Float32Array(COUNT.full * 4);
  for (let i = 0; i < d.length; i++) d[i] = Math.random();
  seeds = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, seeds);
  gl.bufferData(gl.ARRAY_BUFFER, d, gl.STATIC_DRAW);
  sparkBuf = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, sparkBuf);
  gl.bufferData(gl.ARRAY_BUFFER, sparks, gl.DYNAMIC_DRAW);
  gl.enable(gl.BLEND);
  gl.blendFunc(gl.ONE, gl.ONE);
  return true;
}
function fit() {
  if (!host) return;
  W = host.clientWidth; H = host.clientHeight;
  dpr = Math.min(slow ? 1.5 : 2, window.devicePixelRatio || 1);
  const w = Math.round(W * dpr), h = Math.round(H * dpr);
  if (cv.width !== w || cv.height !== h) { cv.width = w; cv.height = h; }
  aim();
}
// 目前這一頁希望場景擺在哪（畫面大小變了、播放條出現了就重問一次）
function aim(jump = false) {
  if (!layout || !W) return;
  let L;
  try { L = layout(W, H); } catch { return; } // 正在換頁，那一頁的東西已經拿掉了：等新的一頁
  S.goal = { g: L.gain ?? 1, P: [L.x ?? W / 2, L.y ?? H / 2, L.r ?? W * 0.6, L.phi ?? 0.45] };
  const q = L.quiet || [-99, -99, -98, -98];
  for (let i = 0; i < 4; i++) quiet[i] = q[i];
  tint.kTo = tint.has ? L.tint ?? 0.25 : 0;
  if (jump) { S.b.P = S.goal.P.slice(); S.b.g = S.goal.g; }
}

function project(P, x, y, z) {
  const cs = Math.cos(P[3]), sn = Math.sin(P[3]), F = P[2] * 2.4;
  const X = x * P[2], Yy = y * P[2], Z = z * P[2], k = F / (F + Z * cs - Yy * sn);
  return [P[0] + X * k, P[1] - (Yy * cs + Z * sn) * k];
}
function burst(x, y, { n = 24, power = 130, up = 0.3, size = 2.6, life = 0.9 } = {}) {
  if (!gl) return;
  for (let i = 0; i < n; i++) {
    const a = Math.random() * Math.PI * 2, v = power * (0.25 + 0.75 * Math.random()), o = sparkAt * SF;
    sparks.set([x, y, Math.cos(a) * v, Math.sin(a) * v - power * up, t, life * (0.5 + 0.5 * Math.random()), size * (0.6 + 0.8 * Math.random())], o);
    sparkAt = (sparkAt + 1) % SPARKS;
  }
  sparkDirty = true;
  wake();
}
// 重拍：從唱盤的溝紋上彈起幾顆，不往封面前面噴
beat.on((p) => {
  if (S.b.id !== ID.disc || S.b.g < 0.5 || p < 0.4 || !raf) return;
  for (let i = 0, n = 2 + Math.round(p * 5); i < n; i++) {
    const a = Math.random() * Math.PI * 2, r = 0.45 + 0.55 * Math.random();
    const [x, y] = project(S.b.P, Math.cos(a) * r, 0.05, Math.sin(a) * r);
    if (x > quiet[0] && x < quiet[2] && y > quiet[1] && y < quiet[3]) continue;
    burst(x, y, { n: 2, power: 34 + 60 * p, up: 1.5, size: 2.3, life: 0.8 });
  }
});

function draw() {
  gl.viewport(0, 0, cv.width, cv.height);
  gl.clearColor(0, 0, 0, 0);
  gl.clear(gl.COLOR_BUFFER_BIT);
  let u = main.u;
  gl.useProgram(main.p);
  gl.bindBuffer(gl.ARRAY_BUFFER, seeds);
  const at = main.at('a');
  gl.enableVertexAttribArray(at);
  gl.vertexAttribPointer(at, 4, gl.FLOAT, false, 0, 0);
  gl.uniform2f(u.uRes, W, H);
  for (const [k, v] of [['uDpr', dpr], ['uT', t], ['uTurn', M.turn], ['uSpin', M.spin], ['uFlow', M.flow], ['uVel', M.vel], ['uLevel', beat.level], ['uEnv', beat.env], ['uK', S.k], ['uPower', M.power], ['uTinted', tint.k]]) gl.uniform1f(u[k], v);
  gl.uniform4fv(u.uA, S.a.P);
  gl.uniform4fv(u.uB, S.b.P);
  gl.uniform2f(u.uAi, S.a.id, S.a.g);
  gl.uniform2f(u.uBi, S.b.id, S.b.g);
  gl.uniform4fv(u.uQuiet, quiet);
  gl.uniform3f(u.uTouch, touch.x, touch.y, touch.z);
  gl.uniform3fv(u.uTint, tint.now);
  gl.uniform1fv(u.uHist, hist);
  gl.drawArrays(gl.POINTS, 0, count);
  gl.disableVertexAttribArray(at);
  if (t - sparks[((sparkAt + SPARKS - 1) % SPARKS) * SF + 4] > 1.5) return; // 沒有火花在飛
  u = spark.u;
  gl.useProgram(spark.p);
  gl.bindBuffer(gl.ARRAY_BUFFER, sparkBuf);
  if (sparkDirty) { gl.bufferSubData(gl.ARRAY_BUFFER, 0, sparks); sparkDirty = false; }
  const ap = spark.at('p'), am = spark.at('m');
  gl.enableVertexAttribArray(ap); gl.enableVertexAttribArray(am);
  gl.vertexAttribPointer(ap, 4, gl.FLOAT, false, SF * 4, 0);
  gl.vertexAttribPointer(am, 3, gl.FLOAT, false, SF * 4, 16);
  gl.uniform2f(u.uRes, W, H);
  gl.uniform1f(u.uDpr, dpr);
  gl.uniform1f(u.uT, t);
  gl.uniform3fv(u.uTint, tint.now);
  gl.uniform1f(u.uTinted, tint.k);
  gl.drawArrays(gl.POINTS, 0, SPARKS);
  gl.disableVertexAttribArray(ap); gl.disableVertexAttribArray(am);
}
const ease = (now, to, dt, speed) => now + (to - now) * (1 - Math.exp(-dt * speed));
function frame(now) {
  raf = 0;
  if (!gl || document.hidden || level === 'off') return;
  raf = requestAnimationFrame(frame);
  const idle = !player.playing && now - lastTouch > 9000 && S.k >= 1;
  if (idle && now - last < 30) return;
  const dt = Math.min(0.05, (now - last) / 1000);
  if (last && !idle) { // 跑不動就減量
    frames++;
    if (now - last > 24) slow += 1;
    if (frames >= 150) { if (slow > 90 && count > 1800) { count = Math.round(count * 0.7); fit(); } frames = 0; slow = slow > 90 ? 1 : 0; }
  }
  last = now;
  t += dt;
  beat.update(now);
  const pos = player.audio.currentTime;
  for (let i = 0; i < HIST; i++) hist[i] = player.playing ? beat.envAt(pos - i * HIST_STEP) * (1 - (i / HIST) * 0.55) + beat.levelAt(pos - i * HIST_STEP) * 0.12 : hist[i] * 0.94;
  S.k = Math.min(1, S.k + dt / 0.95);
  for (let i = 0; i < 4; i++) S.b.P[i] = ease(S.b.P[i], S.goal.P[i], dt, 7);
  S.b.g = ease(S.b.g, S.goal.g, dt, 6);
  M.power = ease(M.power, 1, dt, 1.6);
  M.spinV = ease(M.spinV, player.playing ? 1.35 : 0.05, dt, 1.4); // 停播時像唱盤一樣慢慢停下來
  M.spin = (M.spin + M.spinV * dt) % 6283.1853;
  M.turnV = ease(M.turnV, 0.055, dt, 1.2);
  M.turn += M.turnV * dt;
  M.vel = ease(M.vel, 0, dt, 5);
  touch.z = ease(touch.z, touch.to, dt, touch.to ? 14 : 4);
  for (let i = 0; i < 3; i++) tint.now[i] = ease(tint.now[i], tint.to[i], dt, 2.5);
  tint.k = ease(tint.k, tint.kTo, dt, 2.5);
  draw();
  if (S.goal.g === 0 && S.k >= 1 && S.b.g < 0.01) { cancelAnimationFrame(raf); raf = 0; } // 這一頁不放粒子（看書、看影片、基地）：全暗之後就停
}
function wake() { if (!raf && gl && level !== 'off' && !document.hidden) { last = 0; raf = requestAnimationFrame(frame); } }

function retint() {
  const id = player.current?.coverId;
  covers.tint(id).then((c) => {
    if (player.current?.coverId !== id) return;
    tint.has = !!c;
    if (c) tint.to = c;
    aim();
  });
}

export const particles = {
  get level() { return level; },
  get debug() { return { on: !!raf, count, scene: S.b.id, k: S.k, P: S.b.P, g: S.b.g, tint: tint.now, tk: tint.k, dpr }; },
  mount(el) {
    host = el;
    if (level !== 'off') this.start();
    new ResizeObserver(fit).observe(host);
    const point = (e, down) => {
      const r = host.getBoundingClientRect(), x = e.clientX - r.left;
      lastTouch = performance.now();
      if (!down && touch.to && S.b.id === ID.land) M.turnV = clamp(M.turnV + (x - touch.px) * 0.004, -3, 3); // 首頁：手指一撥，地形跟著轉
      touch.px = x;
      if (touch.z < 0.05) { touch.x = x; touch.y = e.clientY - r.top; } else { touch.x += (x - touch.x) * 0.6; touch.y += (e.clientY - r.top - touch.y) * 0.6; }
    };
    window.addEventListener('pointerdown', (e) => { point(e, true); touch.to = 1; }, { passive: true, capture: true });
    window.addEventListener('pointermove', (e) => { if (touch.to) point(e, false); }, { passive: true, capture: true });
    for (const ev of ['pointerup', 'pointercancel']) window.addEventListener(ev, () => { touch.to = 0; }, { passive: true, capture: true });
    document.addEventListener('visibilitychange', wake);
    player.on((w) => { if (w === 'track') retint(); if (w === 'state') wake(); });
    retint();
  },
  start() {
    if (cv || !host) return;
    cv = document.createElement('canvas');
    host.appendChild(cv);
    try { if (!boot()) throw new Error('no webgl'); } catch (e) { console.warn('粒子開不起來', e); cv.remove(); cv = null; gl = null; return; }
    cv.addEventListener('webglcontextlost', (e) => { e.preventDefault(); cancelAnimationFrame(raf); raf = 0; });
    cv.addEventListener('webglcontextrestored', () => { try { boot(); sparkDirty = true; wake(); } catch { /* 這次就不畫了 */ } });
    count = COUNT[level];
    fit();
    aim(true);
    wake();
  },
  stop() { cancelAnimationFrame(raf); raf = 0; cv?.remove(); cv = null; gl?.getExtension('WEBGL_lose_context')?.loseContext(); gl = null; },
  setLevel(v) {
    level = v;
    localStorage.setItem(STORE, v);
    if (v === 'off') { this.stop(); return; }
    if (!cv) this.start(); else count = COUNT[v];
    wake();
  },
  // 換場景。at(W, H) 回傳 {x, y, r, phi, gain, tint, quiet:[x0,y0,x1,y1]}
  scene(name, at) {
    layout = at;
    const id = ID[name];
    if (id !== S.b.id) {
      if (S.k > 0.4) S.a = { id: S.b.id, g: S.b.g, P: S.b.P.slice() };
      S.b = { id, g: 0, P: [0, 0, 1, 0.5] };
      S.k = 0;
      aim(true);
    } else aim();
    wake();
  },
  relayout() { aim(); },
  // 翻封面：唱盤跟著刷、地板跟著流
  flow(d) { M.flow += d; M.vel = clamp(M.vel + d * 6, -14, 14); M.spin -= d * 0.55; lastTouch = performance.now(); },
  burst,
};
