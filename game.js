// game.js — отрисовка, управление, сеть (PeerJS), главный цикл
(function () {
'use strict';
const Sim = window.Sim, W = Sim.W, H = Sim.H, GY = Sim.GY, A = Sim.A, B = Sim.B;
const STEP = 1000 / 60;
const $ = function (id) { return document.getElementById(id); };
const cv = $('cv'), ctx = cv.getContext('2d');
const isTouch = ('ontouchstart' in window) || (navigator.maxTouchPoints > 0);
if (isTouch) document.body.classList.add('touch');

let mode = 'menu';          // menu | host | guest | bot | local2p
let S = null, V = null;     // S — симуляция (у хоста/локально), V — снимок для отрисовки
let me = 0;                 // каким бойцом управляю с этого устройства
let acc = 0, last = performance.now(), shake = 0, ping = 0, lastRx = 0, debug = false;
let peer = null, conn = null, ai = null, bg = null;
let rem = { h: 0, p: 0, ts: 0 };
const fx = [];

// ---------------------------------------------------------------- размер
function resize() {
  const vw = window.innerWidth, vh = window.innerHeight;
  const s = Math.min(vw / W, vh / H);
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  cv.style.width = Math.round(W * s) + 'px';
  cv.style.height = Math.round(H * s) + 'px';
  cv.width = Math.max(2, Math.round(W * s * dpr));
  cv.height = Math.max(2, Math.round(H * s * dpr));
  makeBG();
}
function poly(g, col, pts) {
  g.fillStyle = col; g.beginPath(); g.moveTo(pts[0][0], pts[0][1]);
  for (let i = 1; i < pts.length; i++) g.lineTo(pts[i][0], pts[i][1]);
  g.closePath(); g.fill();
}
function makeBG() {
  const c = document.createElement('canvas');
  c.width = cv.width; c.height = cv.height;
  const g = c.getContext('2d');
  g.setTransform(c.width / W, 0, 0, c.height / H, 0, 0);
  const sky = g.createLinearGradient(0, 0, 0, GY);
  sky.addColorStop(0, '#120828'); sky.addColorStop(0.5, '#5d2458');
  sky.addColorStop(0.8, '#e0653f'); sky.addColorStop(1, '#ffb55e');
  g.fillStyle = sky; g.fillRect(0, 0, W, H);
  let seed = 7;
  const rnd = function () { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
  g.fillStyle = '#fff';
  for (let i = 0; i < 50; i++) {
    g.globalAlpha = 0.25 + rnd() * 0.6;
    const r = rnd() * 1.4 + 0.4;
    g.fillRect(rnd() * W, rnd() * GY * 0.45, r, r);
  }
  g.globalAlpha = 1;
  const sg = g.createRadialGradient(500, GY - 100, 10, 500, GY - 100, 230);
  sg.addColorStop(0, 'rgba(255,240,200,1)'); sg.addColorStop(0.25, 'rgba(255,205,130,.85)'); sg.addColorStop(1, 'rgba(255,150,80,0)');
  g.fillStyle = sg; g.beginPath(); g.arc(500, GY - 100, 230, 0, 6.3); g.fill();
  g.fillStyle = '#fff1c8'; g.beginPath(); g.arc(500, GY - 100, 68, 0, 6.3); g.fill();
  poly(g, '#4a2050', [[0, GY - 60], [90, GY - 130], [200, GY - 80], [330, GY - 175], [450, GY - 95], [610, GY - 160], [740, GY - 90], [860, GY - 140], [W, GY - 70], [W, GY], [0, GY]]);
  poly(g, '#1f0e30', [[0, GY - 30], [150, GY - 80], [300, GY - 40], [520, GY - 70], [700, GY - 35], [850, GY - 85], [W, GY - 40], [W, GY], [0, GY]]);
  const gr = g.createLinearGradient(0, GY - 6, 0, H);
  gr.addColorStop(0, '#2a1430'); gr.addColorStop(1, '#06030a');
  g.fillStyle = gr; g.fillRect(0, GY - 6, W, H - GY + 6);
  g.fillStyle = 'rgba(255,170,100,.4)'; g.fillRect(0, GY - 6, W, 2);
  g.fillStyle = 'rgba(255,255,255,.05)';
  for (let y = GY + 14; y < H; y += 16) g.fillRect(0, y, W, 1);
  bg = c;
}

// ---------------------------------------------------------------- звук
let ac = null;
function audioInit() {
  try {
    if (!ac) { const C = window.AudioContext || window.webkitAudioContext; if (C) ac = new C(); }
    if (ac && ac.state === 'suspended') ac.resume();
  } catch (e) { /* без звука */ }
}
function tone(f0, f1, d, type, vol) {
  if (!ac || ac.state !== 'running') return;
  const t = ac.currentTime, o = ac.createOscillator(), g = ac.createGain();
  o.type = type; o.frequency.setValueAtTime(f0, t);
  o.frequency.exponentialRampToValueAtTime(Math.max(1, f1), t + d);
  g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.001, t + d);
  o.connect(g); g.connect(ac.destination); o.start(t); o.stop(t + d + 0.02);
}
function snd(k, big) {
  switch (k) {
    case 'hit': tone(big ? 220 : 300, 50, big ? 0.22 : 0.14, 'sawtooth', big ? 0.22 : 0.16); break;
    case 'blk': tone(500, 300, 0.08, 'square', 0.08); break;
    case 'ko': tone(160, 30, 0.6, 'sawtooth', 0.25); break;
    case 'thud': tone(90, 35, 0.15, 'sine', 0.25); break;
    case 'sw': tone(700, 250, 0.07, 'triangle', 0.05); break;
  }
}

// ---------------------------------------------------------------- эффекты
function spark(x, y, n, col, spd) {
  for (let i = 0; i < n; i++) {
    const a = Math.random() * 6.283, v = (1 + Math.random() * 3) * spd;
    fx.push({ x: x, y: y, vx: Math.cos(a) * v, vy: Math.sin(a) * v - 1, l: 14 + Math.random() * 10, m: 24, c: col, r: 2 + Math.random() * 3 });
  }
}
function onEvents(ev) {
  if (!ev) return;
  for (let i = 0; i < ev.length; i++) {
    const e = ev[i];
    switch (e.k) {
      case 'hit':
        spark(e.x, e.y, e.big ? 16 : 9, '#ffe9a8', e.big ? 1.6 : 1);
        fx.push({ ring: 1, x: e.x, y: e.y, r: 6, l: 10, m: 10, c: '#fff' });
        shake = Math.max(shake, e.big ? 9 : 5); snd('hit', e.big); break;
      case 'blk': spark(e.x, e.y, 6, '#8fd8ff', 0.8); shake = Math.max(shake, 2); snd('blk'); break;
      case 'ko': spark(e.x, e.y, 28, '#ff7a5a', 2); shake = 14; snd('ko'); break;
      case 'thud': shake = Math.max(shake, 4); snd('thud'); break;
      case 'sw': snd('sw'); break;
    }
  }
}
function updateFx(k) {
  for (let i = fx.length - 1; i >= 0; i--) {
    const p = fx[i];
    p.l -= k;
    if (p.l <= 0) { fx.splice(i, 1); continue; }
    if (p.ring) { p.r += 4 * k; continue; }
    p.x += p.vx * k; p.y += p.vy * k; p.vy += 0.18 * k; p.vx *= 0.97;
  }
  shake *= Math.pow(0.86, k);
}

// ---------------------------------------------------------------- управление
const kb = [0, 0], pend = [0, 0];
let tc = 0;   // удержанные кнопки сенсорного управления
const PUSH = B.P | B.K | B.U;
const MAP1 = { KeyA: B.L, ArrowLeft: B.L, KeyD: B.R, ArrowRight: B.R, KeyW: B.U, ArrowUp: B.U, Space: B.U,
  KeyS: B.D, ArrowDown: B.D, KeyF: B.P, KeyJ: B.P, KeyZ: B.P, KeyG: B.K, KeyK: B.K, KeyX: B.K };
const MAPA = { KeyA: B.L, KeyD: B.R, KeyW: B.U, KeyS: B.D, KeyF: B.P, KeyG: B.K };
const MAPB = { ArrowLeft: B.L, ArrowRight: B.R, ArrowUp: B.U, ArrowDown: B.D, KeyK: B.P, KeyL: B.K };

function clearInput() { kb[0] = kb[1] = 0; pend[0] = pend[1] = 0; tc = 0; $('knob').style.transform = ''; }
function key(e, down) {
  if (mode === 'menu') return;
  let hit = false;
  const apply = function (map, pl) {
    const b = map[e.code]; if (!b) return;
    hit = true;
    if (down) { if (!e.repeat) { kb[pl] |= b; pend[pl] |= (b & PUSH); } } else kb[pl] &= ~b;
  };
  if (mode === 'local2p') { apply(MAPA, 0); apply(MAPB, 1); } else apply(MAP1, me);
  if (down && e.code === 'KeyV') debug = !debug;
  if (hit) e.preventDefault();
}
window.addEventListener('keydown', function (e) { key(e, true); });
window.addEventListener('keyup', function (e) { key(e, false); });
window.addEventListener('blur', clearInput);
document.addEventListener('gesturestart', function (e) { e.preventDefault(); });
document.addEventListener('contextmenu', function (e) { e.preventDefault(); });
document.addEventListener('touchmove', function (e) { if (mode !== 'menu') e.preventDefault(); }, { passive: false });

const pad = $('pad'), knob = $('knob');
let padId = null;
function padUpdate(e) {
  const r = pad.getBoundingClientRect();
  let dx = (e.clientX - (r.left + r.width / 2)) / (r.width / 2);
  let dy = (e.clientY - (r.top + r.height / 2)) / (r.height / 2);
  const m = Math.hypot(dx, dy);
  if (m > 1) { dx /= m; dy /= m; }
  let b = 0;
  if (dx < -0.32) b |= B.L; else if (dx > 0.32) b |= B.R;
  if (dy < -0.32) b |= B.U; else if (dy > 0.32) b |= B.D;
  if ((b & B.U) && !(tc & B.U)) pend[me] |= B.U;
  tc = (tc & ~(B.L | B.R | B.U | B.D)) | b;
  knob.style.transform = 'translate(' + (dx * r.width * 0.28) + 'px,' + (dy * r.height * 0.28) + 'px)';
}
function padRelease() {
  padId = null; tc &= ~(B.L | B.R | B.U | B.D); knob.style.transform = '';
}
pad.addEventListener('pointerdown', function (e) {
  if (padId !== null) return;
  padId = e.pointerId;
  try { pad.setPointerCapture(e.pointerId); } catch (_) { /* ok */ }
  audioInit(); padUpdate(e); e.preventDefault();
});
pad.addEventListener('pointermove', function (e) { if (e.pointerId === padId) padUpdate(e); });
pad.addEventListener('pointerup', function (e) { if (e.pointerId === padId) padRelease(); });
pad.addEventListener('pointercancel', function (e) { if (e.pointerId === padId) padRelease(); });
pad.addEventListener('lostpointercapture', function (e) { if (e.pointerId === padId) padRelease(); });

Array.prototype.forEach.call(document.querySelectorAll('.act'), function (el) {
  const bit = +el.getAttribute('data-bit');
  let id = null;
  el.addEventListener('pointerdown', function (e) {
    e.preventDefault(); id = e.pointerId;
    try { el.setPointerCapture(id); } catch (_) { /* ok */ }
    tc |= bit; pend[me] |= bit; el.classList.add('on'); audioInit();
  });
  const up = function (e) {
    if (e.pointerId !== id) return;
    id = null; tc &= ~bit; el.classList.remove('on');
  };
  el.addEventListener('pointerup', up);
  el.addEventListener('pointercancel', up);
  el.addEventListener('lostpointercapture', up);
});

function take(i) {
  const h = kb[i] | (i === me ? tc : 0);
  const p = pend[i]; pend[i] = 0;
  return { h: h, p: p };
}

// ---------------------------------------------------------------- рисование бойцов
const IDLE = [0.12, 0.5, 1.5, 0.1, 1.9, 0.35, -0.5, -0.4, -0.4];
const PO = {
  jump:   [0.1, 0.8, 1.8, 0.3, 1.9, 0.9, -1.2, 0.2, -1.5],
  crouch: [0.25, 0.6, 1.7, 0.2, 2.0, 1.3, -1.8, 0.8, -1.7],
  guard:  [0.2, 0.6, 2.2, 0.4, 2.3, 0.4, -0.5, -0.4, -0.4],
  cguard: [0.3, 0.6, 2.2, 0.4, 2.3, 1.3, -1.8, 0.8, -1.7],
  hurt:   [-0.35, -0.2, 0.6, -0.4, 0.8, 0.2, -0.4, -0.5, -0.3],
  lie:    [0, 0.1, 0.3, -0.1, 0.3, 0.1, -0.1, -0.1, -0.1],
  win:    [0, 2.7, 0.3, 2.9, 0.2, 0.25, -0.3, -0.25, -0.2],
  jab:    [0.25, 1.55, 0.1, 0.1, 1.9, 0.35, -0.5, -0.4, -0.4],
  hp:     [0.4, 0.5, 1.5, 1.5, 0.1, 0.6, -0.7, -0.7, -0.3],
  up:     [0.05, 2.7, 0.1, 0.1, 1.9, 0.9, -1.3, -0.3, -1.2],
  kk:     [-0.2, 0.5, 1.5, 0.1, 1.9, 1.5, 0.0, -0.1, -0.05],
  rh:     [-0.5, 0.3, 1.2, -0.4, 1.0, 2.1, 0.1, -0.1, -0.05],
  sw:     [0.4, 0.3, 1.0, -0.4, 0.6, 1.3, 0.0, 1.3, -1.8],
  ap:     [0.2, 1.6, 0.0, 0.1, 1.9, 0.9, -1.2, 0.3, -1.5],
  ak:     [-0.1, 0.5, 1.5, 0.1, 1.9, 1.5, 0.0, 0.2, -1.4]
};
function mix(a, b, e) { const r = []; for (let i = 0; i < a.length; i++) r.push(a[i] + (b[i] - a[i]) * e); return r; }
function atkPose(f) {
  const a = A[f.atk], t = f.t;
  let e;
  if (t < a.s) e = t / a.s; else if (t < a.s + a.a) e = 1; else e = Math.max(0, 1 - (t - a.s - a.a) / Math.min(a.r, 12));
  e = e * e * (3 - 2 * e);
  return mix(a.air ? PO.jump : (a.cr ? PO.crouch : IDLE), PO[f.atk], e);
}
function poseOf(f, i, v, tm) {
  let p, th = 0;
  const over = v.phase === 'over' || v.phase === 'match';
  switch (f.st) {
    case 'crouch': p = f.gd ? PO.cguard : PO.crouch; break;
    case 'jump': p = PO.jump; break;
    case 'atk': p = atkPose(f); break;
    case 'hurt': p = PO.hurt; break;
    case 'block': p = f.cr ? PO.cguard : PO.guard; break;
    case 'fall': p = PO.hurt; th = Math.min(1.5, 0.25 + f.t * 0.1); break;
    case 'down': p = PO.lie; th = 1.5708; break;
    case 'getup': { const k = Math.min(1, f.t / 18); p = mix(PO.lie, PO.crouch, k); th = 1.5708 * (1 - k); break; }
    default: {
      if (over && v.w === i && f.hp > 0) { p = PO.win; break; }
      p = IDLE.slice();
      if (f.st === 'walk') {
        const ph = f.x * 0.075, c = Math.cos(ph), s = Math.sin(ph);
        p[5] = 0.3 + 0.6 * s; p[6] = -0.25 - 0.45 * Math.max(0, c);
        p[7] = -0.3 - 0.6 * s; p[8] = -0.25 - 0.45 * Math.max(0, -c);
      } else {
        const b = Math.sin(tm * 0.006 + i) * 0.04; p[1] += b; p[3] -= b;
      }
      if (f.gd === 'S') { p[0] = 0.2; p[1] = 0.6; p[2] = 2.2; p[3] = 0.4; p[4] = 2.3; }
    }
  }
  return { p: p, th: th };
}
function skel(p, fc) {
  const lean = p[0], T = 52;
  const neck = { x: Math.sin(lean) * T * fc, y: -Math.cos(lean) * T };
  const sh = { x: neck.x * 0.92, y: neck.y * 0.92 };
  const head = { x: neck.x + Math.sin(lean) * 17 * fc, y: neck.y - Math.cos(lean) * 17 };
  const limb = function (o, a1, l1, a2, l2) {
    const m = { x: o.x + Math.sin(a1) * l1 * fc, y: o.y + Math.cos(a1) * l1 };
    const b = a1 + a2;
    return [o, m, { x: m.x + Math.sin(b) * l2 * fc, y: m.y + Math.cos(b) * l2 }];
  };
  const hip = { x: 0, y: 0 };
  return { hip: hip, neck: neck, sh: sh, head: head,
    fa: limb(sh, p[1], 28, p[2], 28), ba: limb(sh, p[3], 28, p[4], 28),
    fl: limb(hip, p[5], 38, p[6], 38), bl: limb(hip, p[7], 38, p[8], 38) };
}
function line(g, pts, w) {
  g.lineWidth = w; g.beginPath(); g.moveTo(pts[0].x, pts[0].y);
  for (let i = 1; i < pts.length; i++) g.lineTo(pts[i].x, pts[i].y);
  g.stroke();
}
function drawFighter(g, f, i, v, tm) {
  const col = i ? '#ff5a4f' : '#46d2ff', fc = f.face;
  const po = poseOf(f, i, v, tm), sk = skel(po.p, fc), th = po.th;
  const phi = -fc * th, cs = Math.cos(phi), sn = Math.sin(phi);
  const R = th ? function (q) { return { x: q.x * cs - q.y * sn, y: q.x * sn + q.y * cs }; } : function (q) { return q; };
  const foot = function (a) { return R({ x: a.x + fc * 11, y: a.y + 3 }); };
  const P = { hip: R(sk.hip), neck: R(sk.neck), head: R(sk.head),
    fa: sk.fa.map(R), ba: sk.ba.map(R), fl: sk.fl.map(R).concat([foot(sk.fl[2])]), bl: sk.bl.map(R).concat([foot(sk.bl[2])]) };
  let mY = P.head.y + 12;
  const chk = function (arr) { for (let k = 0; k < arr.length; k++) if (arr[k].y + 6 > mY) mY = arr[k].y + 6; };
  chk(P.fa); chk(P.ba); chk(P.fl); chk(P.bl); chk([P.hip]);
  const ox = f.x, oy = GY - f.y - mY;
  const T = function (q) { return { x: q.x + ox, y: q.y + oy }; };
  const Q = { hip: T(P.hip), neck: T(P.neck), head: T(P.head), fa: P.fa.map(T), ba: P.ba.map(T), fl: P.fl.map(T), bl: P.bl.map(T) };
  const flash = (f.st === 'hurt' || f.st === 'fall') && f.t < 3;

  // тень на земле
  g.fillStyle = 'rgba(0,0,0,.35)';
  g.beginPath();
  g.ellipse(f.x, GY + 4, (th > 1 ? 80 : 40) * (1 - Math.min(f.y, 150) / 300), 7, 0, 0, 6.283);
  g.fill();

  const body = function (ex, cb, cf, al) {
    g.globalAlpha = al; g.lineCap = 'round'; g.lineJoin = 'round';
    g.strokeStyle = cb; g.fillStyle = cb;
    line(g, Q.ba, 9 + ex); line(g, Q.bl, 12 + ex);
    g.strokeStyle = cf; g.fillStyle = cf;
    line(g, [Q.hip, Q.neck], 19 + ex);
    line(g, [Q.neck, Q.head], 9 + ex);
    g.beginPath(); g.arc(Q.head.x, Q.head.y, 12 + ex / 2, 0, 6.283); g.fill();
    line(g, Q.fl, 13 + ex); line(g, Q.fa, 10 + ex);
  };
  body(5, col, col, 0.35);
  body(0, flash ? '#fff' : '#0e0e16', flash ? '#fff' : '#05050a', 1);
  g.globalAlpha = 1;

  // глаз и шарф
  const eye = T(R({ x: sk.head.x + fc * 6, y: sk.head.y - 2 }));
  g.fillStyle = col; g.fillRect(eye.x - 3, eye.y - 1.5, 6, 3);
  g.strokeStyle = col; g.lineWidth = 4; g.lineCap = 'round'; g.lineJoin = 'round';
  g.beginPath();
  for (let k = 0; k < 4; k++) {
    const q = T(R({ x: sk.head.x - fc * (8 + k * 9), y: sk.head.y - 1 + Math.sin(tm * 0.012 + k) * 3 + k * 1.5 }));
    if (k === 0) g.moveTo(q.x, q.y); else g.lineTo(q.x, q.y);
  }
  g.stroke();

  if (debug) {
    g.lineWidth = 1;
    g.strokeStyle = '#0f0';
    g.strokeRect(f.x - 20, GY - f.y - (f.cr ? 95 : 160), 40, f.cr ? 95 : 160);
    if (f.st === 'atk') {
      const a = A[f.atk], on = f.t >= a.s && f.t < a.s + a.a;
      g.strokeStyle = on ? '#f33' : '#555';
      const x0 = fc > 0 ? f.x + a.x0 : f.x - a.x1;
      g.strokeRect(x0, GY - f.y - a.y1, a.x1 - a.x0, a.y1 - a.y0);
    }
  }
}

// ---------------------------------------------------------------- HUD
function rr(g, x, y, w, h, r) {
  g.beginPath(); g.moveTo(x + r, y); g.arcTo(x + w, y, x + w, y + h, r); g.arcTo(x + w, y + h, x, y + h, r);
  g.arcTo(x, y + h, x, y, r); g.arcTo(x, y, x + w, y, r); g.closePath();
}
function nameOf(i) {
  let n = mode === 'bot' ? (i ? 'БОТ' : 'ИГРОК') : 'ИГРОК ' + (i + 1);
  if ((mode === 'host' || mode === 'guest') && i === me) n += ' (ВЫ)';
  return n;
}
function ctext(g, t, y, size, col) {
  g.font = '900 ' + size + 'px system-ui, -apple-system, sans-serif';
  g.textAlign = 'center'; g.textBaseline = 'alphabetic';
  g.lineJoin = 'round'; g.lineWidth = size / 7; g.strokeStyle = 'rgba(0,0,0,.75)';
  g.strokeText(t, W / 2, y); g.fillStyle = col; g.fillText(t, W / 2, y);
}
function hud(g, v) {
  for (let i = 0; i < 2; i++) {
    const x = i ? 564 : 36, w = 360, y = 20, h = 20;
    g.fillStyle = 'rgba(0,0,0,.55)'; rr(g, x - 3, y - 3, w + 6, h + 6, 8); g.fill();
    const hp = Math.max(0, v.f[i].hp) / 100, fw = w * hp;
    g.fillStyle = hp > 0.5 ? '#ffd24a' : hp > 0.25 ? '#ff9a3c' : '#ff4a3c';
    if (fw > 0) { if (i === 0) g.fillRect(x, y, fw, h); else g.fillRect(x + w - fw, y, fw, h); }
    g.font = '700 14px system-ui, sans-serif'; g.textBaseline = 'alphabetic';
    g.textAlign = i ? 'right' : 'left'; g.fillStyle = '#fff';
    g.fillText(nameOf(i), i ? x + w : x, y + h + 20);
    for (let k = 0; k < 2; k++) {
      const px = i ? x + 8 + k * 18 : x + w - 8 - k * 18;
      g.fillStyle = k < v.wins[i] ? '#ffd24a' : 'rgba(255,255,255,.25)';
      g.beginPath(); g.arc(px, y + h + 16, 6, 0, 6.283); g.fill();
    }
    const o = v.f[1 - i];
    if (o.combo >= 2) {
      g.font = '900 30px system-ui, sans-serif'; g.textAlign = i ? 'right' : 'left';
      g.lineWidth = 4; g.strokeStyle = 'rgba(0,0,0,.7)'; g.lineJoin = 'round';
      const t = o.combo + ' КОМБО!', tx = i ? W - 40 : 40;
      g.strokeText(t, tx, 140); g.fillStyle = '#ffd24a'; g.fillText(t, tx, 140);
    }
  }
  g.fillStyle = 'rgba(0,0,0,.6)'; rr(g, W / 2 - 34, 14, 68, 46, 10); g.fill();
  g.font = '900 30px system-ui, sans-serif'; g.textAlign = 'center'; g.fillStyle = '#fff';
  g.fillText(String(Math.max(0, Math.ceil(v.time / 60))), W / 2, 48);
  g.font = '700 12px system-ui, sans-serif'; g.fillStyle = '#e8d9ff';
  g.fillText('РАУНД ' + v.round, W / 2, 78);

  if (v.phase === 'intro') {
    ctext(g, v.pt < 60 ? 'РАУНД ' + v.round : 'БОЙ!', 250, v.pt < 60 ? 64 : 84, '#ffd89a');
  } else if (v.phase === 'over') {
    const ko = v.f[0].hp <= 0 || v.f[1].hp <= 0;
    ctext(g, ko ? 'K.O.' : 'ВРЕМЯ', 240, 96, '#ff6a4a');
    ctext(g, v.w >= 0 ? nameOf(v.w) + ' выигрывает раунд' : 'Ничья', 290, 28, '#fff');
  } else if (v.phase === 'match') {
    ctext(g, 'ПОБЕДА: ' + nameOf(v.w), 240, 52, '#ffd89a');
    ctext(g, 'Новый матч через ' + Math.max(0, Math.ceil((360 - v.pt) / 60)) + ' с', 290, 22, '#fff');
  }
  if (mode === 'guest' && ping) {
    g.font = '12px system-ui, sans-serif'; g.textAlign = 'center'; g.fillStyle = 'rgba(255,255,255,.55)';
    g.fillText('пинг ' + Math.round(ping) + ' мс', W / 2, H - 8);
  }
}

function render(tm) {
  const g = ctx;
  g.setTransform(1, 0, 0, 1, 0, 0);
  if (bg) g.drawImage(bg, 0, 0); else { g.fillStyle = '#0b0714'; g.fillRect(0, 0, cv.width, cv.height); }
  g.setTransform(cv.width / W, 0, 0, cv.height / H, 0, 0);
  if (mode === 'menu') return;
  if (!V) { ctext(g, 'Ждём кадры от хоста…', 270, 34, '#fff'); return; }
  g.save();
  if (shake > 0.3) g.translate((Math.random() - 0.5) * shake, (Math.random() - 0.5) * shake);
  const order = (V.f[0].st === 'atk' && V.f[1].st !== 'atk') ? [1, 0] : [0, 1];
  for (let k = 0; k < 2; k++) drawFighter(g, V.f[order[k]], order[k], V, tm);
  for (let k = 0; k < fx.length; k++) {
    const p = fx[k];
    g.globalAlpha = Math.max(0, Math.min(1, p.l / (p.m || 24)));
    if (p.ring) { g.strokeStyle = p.c; g.lineWidth = 3; g.beginPath(); g.arc(p.x, p.y, p.r, 0, 6.283); g.stroke(); }
    else { g.fillStyle = p.c; g.fillRect(p.x - p.r / 2, p.y - p.r / 2, p.r, p.r); }
  }
  g.globalAlpha = 1;
  g.restore();
  hud(g, V);
}

// ---------------------------------------------------------------- сеть
const PREFIX = 'shduel-';
const ICE = { iceServers: [
  { urls: 'stun:stun.l.google.com:19302' },
  { urls: 'stun:global.stun.twilio.com:3478' },
  { urls: 'turn:openrelay.metered.ca:80', username: 'openrelayproject', credential: 'openrelayproject' },
  { urls: 'turn:openrelay.metered.ca:443', username: 'openrelayproject', credential: 'openrelayproject' }
] };
function loadPeer() {
  return new Promise(function (res, rej) {
    if (window.Peer) return res();
    const urls = ['https://unpkg.com/peerjs@1.5.4/dist/peerjs.min.js', 'https://cdn.jsdelivr.net/npm/peerjs@1.5.4/dist/peerjs.min.js'];
    let i = 0;
    const next = function () {
      if (i >= urls.length) return rej(new Error('peerjs'));
      const s = document.createElement('script');
      s.src = urls[i++];
      s.onload = function () { if (window.Peer) res(); else next(); };
      s.onerror = next;
      document.head.appendChild(s);
    };
    next();
  });
}
function randCode() {
  const c = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; let r = '';
  for (let i = 0; i < 4; i++) r += c.charAt(Math.floor(Math.random() * c.length));
  return r;
}
function status(t) { $('status').textContent = t || ''; }
function toast(t) {
  const el = $('toast'); el.textContent = t; el.classList.add('show');
  setTimeout(function () { el.classList.remove('show'); }, 2200);
}
function showMenu() {
  document.body.classList.remove('ingame');
  $('menu').hidden = false; $('mMain').hidden = false; $('mWait').hidden = true;
}
function enterGame(m) {
  mode = m; $('menu').hidden = true; document.body.classList.add('ingame');
  fx.length = 0; shake = 0; ping = 0; acc = 0; last = performance.now(); clearInput();
}
function cleanup() {
  const c = conn, p = peer; conn = null; peer = null;
  try { if (c) c.close(); } catch (e) { /* ok */ }
  try { if (p) p.destroy(); } catch (e) { /* ok */ }
}
function toMenu(msg) {
  cleanup(); mode = 'menu'; S = null; V = null; clearInput(); showMenu(); status(msg || '');
}
function onData(m) {
  if (!m) return;
  lastRx = performance.now();
  if (m.t === 'i' && mode === 'host') { rem.h = m.h | 0; rem.p |= (m.p | 0); rem.ts = m.ts || 0; }
  else if (m.t === 's' && mode === 'guest') {
    V = m;
    if (m.ack) { const r = performance.now() - m.ack; ping = ping ? ping * 0.9 + r * 0.1 : r; }
    onEvents(m.ev);
  }
}
function wire(c) {
  c.on('data', onData);
  c.on('close', function () { if (c === conn) toMenu('Соединение закрыто'); });
  c.on('error', function () { if (c === conn) toMenu('Ошибка соединения'); });
}
async function hostRoom() {
  audioInit(); status('Подключаюсь к серверу…');
  try { await loadPeer(); } catch (e) { status('Не загрузилась библиотека PeerJS. Нужен интернет.'); return; }
  let tries = 0;
  const make = function () {
    const code = randCode();
    const p = new window.Peer(PREFIX + code, { config: ICE, debug: 0 });
    peer = p;
    p.on('open', function () {
      $('mMain').hidden = true; $('mWait').hidden = false; $('roomCode').textContent = code; status('');
    });
    p.on('connection', function (c) {
      if (conn) { c.on('open', function () { c.close(); }); return; }
      conn = c; wire(c);
      c.on('open', function () {
        rem = { h: 0, p: 0, ts: 0 }; me = 0; S = Sim.newSim(); V = Sim.snap(S); lastRx = performance.now();
        enterGame('host');
      });
    });
    p.on('error', function (err) {
      if (err && err.type === 'unavailable-id' && tries++ < 5) { try { p.destroy(); } catch (e) { /* ok */ } make(); }
      else toMenu('Ошибка сети: ' + ((err && err.type) || err));
    });
  };
  make();
}
async function joinRoom() {
  const code = $('code').value.trim().toUpperCase();
  if (code.length !== 4) { status('Введи 4 символа кода'); return; }
  audioInit(); status('Подключаюсь…');
  try { await loadPeer(); } catch (e) { status('Не загрузилась библиотека PeerJS. Нужен интернет.'); return; }
  const p = new window.Peer({ config: ICE, debug: 0 });
  peer = p;
  const to = setTimeout(function () { if (mode === 'menu') toMenu('Не удалось подключиться. Проверь код.'); }, 15000);
  p.on('open', function () {
    const c = p.connect(PREFIX + code, { reliable: true, serialization: 'json' });
    conn = c; wire(c);
    c.on('open', function () {
      clearTimeout(to); me = 1; V = null; lastRx = performance.now(); enterGame('guest');
    });
  });
  p.on('error', function (err) {
    clearTimeout(to);
    toMenu(err && err.type === 'peer-unavailable' ? 'Комната с таким кодом не найдена' : 'Ошибка сети: ' + ((err && err.type) || err));
  });
}

// ---------------------------------------------------------------- цикл
let lastSend = 0;
function sendInput(ts) {
  if (!conn || !conn.open) return;
  const p = pend[me];
  if (p || ts - lastSend >= 14) {
    conn.send({ t: 'i', h: kb[me] | tc, p: p, ts: performance.now() });
    pend[me] = 0; lastSend = ts;
  }
}
function tick() {
  const i0 = take(0);
  let i1;
  if (mode === 'host') { i1 = { h: rem.h, p: rem.p }; rem.p = 0; }
  else if (mode === 'bot') i1 = Sim.aiStep(ai, S, 1);
  else i1 = take(1);
  Sim.step(S, i0, i1);
  if (S.ev.length) onEvents(S.ev);
  if (mode === 'host' && conn && conn.open) {
    const dc = conn.dataChannel;
    if (!dc || dc.bufferedAmount < 65536) {
      const m = Sim.snap(S); m.t = 's'; m.ack = rem.ts; conn.send(m);
    }
  }
}
function frame(ts) {
  requestAnimationFrame(frame);
  const dt = Math.min(100, Math.max(0, ts - last)); last = ts;
  if (mode === 'host' || mode === 'bot' || mode === 'local2p') {
    acc += dt;
    let n = 0;
    while (acc >= STEP && n < 6) { acc -= STEP; n++; tick(); }
    if (n >= 6) acc = 0;
    V = Sim.snap(S);
  } else if (mode === 'guest') sendInput(ts);
  if ((mode === 'host' || mode === 'guest') && performance.now() - lastRx > 4000) toMenu('Связь потеряна');
  updateFx(dt / 16.667);
  render(ts);
}

// ---------------------------------------------------------------- меню
$('bHost').addEventListener('click', hostRoom);
$('bJoin').addEventListener('click', joinRoom);
$('bCancel').addEventListener('click', function () { toMenu(''); });
$('bBot').addEventListener('click', function () {
  audioInit(); me = 0; S = Sim.newSim(); ai = Sim.mkAI(); enterGame('bot');
});
$('bLocal').addEventListener('click', function () {
  audioInit(); me = 0; S = Sim.newSim(); enterGame('local2p');
  toast('P1: WASD + F/G   P2: стрелки + K/L');
});
$('quit').addEventListener('click', function () { toMenu(''); });
$('code').addEventListener('input', function () {
  this.value = this.value.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 4);
});
$('code').addEventListener('keydown', function (e) { if (e.key === 'Enter') joinRoom(); });

window.addEventListener('resize', resize);
window.addEventListener('orientationchange', function () { setTimeout(resize, 250); });
resize();
requestAnimationFrame(frame);
})();
