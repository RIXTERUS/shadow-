// sim.js — игровая логика (считается на хосте / локально). Без DOM.
(function (root) {
'use strict';
const W = 960, H = 540, GY = 452, G = 0.85;
const L = 1, R = 2, U = 4, D = 8, P = 16, K = 32;

// Атаки. s = старт (кадры до удара), a = активные кадры, r = восстановление.
// Хитбокс: x0..x1 вперёд от центра, y0..y1 высота над землёй. lvl: H верх, M середина, L низ.
const A = {
  jab: { s: 3, a: 3, r: 9,  dmg: 6,  x0: 20, x1: 88,  y0: 100, y1: 140, lvl: 'M', kb: 3.5, stun: 13, hs: 3, lunge: 0 },
  hp:  { s: 8, a: 3, r: 15, dmg: 11, x0: 20, x1: 100, y0: 95,  y1: 135, lvl: 'M', kb: 8,   stun: 20, hs: 5, lunge: 3.2 },
  up:  { s: 6, a: 4, r: 18, dmg: 9,  x0: 15, x1: 70,  y0: 60,  y1: 165, lvl: 'M', kb: 4,   stun: 0,  hs: 6, lunge: 0, fly: 1, cr: 1 },
  kk:  { s: 5, a: 3, r: 11, dmg: 8,  x0: 20, x1: 115, y0: 55,  y1: 110, lvl: 'M', kb: 5,   stun: 16, hs: 4, lunge: 0 },
  rh:  { s: 10, a: 4, r: 17, dmg: 13, x0: 20, x1: 130, y0: 105, y1: 155, lvl: 'H', kb: 10, stun: 22, hs: 6, lunge: 2 },
  sw:  { s: 7, a: 4, r: 18, dmg: 9,  x0: 20, x1: 120, y0: 0,   y1: 28,  lvl: 'L', kb: 3,   stun: 0,  hs: 5, lunge: 0, fly: 1, cr: 1 },
  ap:  { s: 3, a: 10, r: 60, dmg: 7, x0: 15, x1: 80,  y0: 60,  y1: 120, lvl: 'M', kb: 5,   stun: 15, hs: 3, air: 1 },
  ak:  { s: 4, a: 10, r: 60, dmg: 9, x0: 15, x1: 105, y0: 0,   y1: 70,  lvl: 'M', kb: 6,   stun: 17, hs: 4, air: 1 }
};

function newF(x, face) {
  return { x: x, y: 0, vx: 0, vy: 0, face: face, hp: 100, st: 'idle', t: 0, atk: '', hit: 0, canc: 0,
    chain: 0, stun: 0, buf: 0, bt: 0, combo: 0, inv: 0, gd: '', bg: '', ko: 0, cr: 0, h: 0, p: 0, ph: 0 };
}
function go(f, st) { f.st = st; f.t = 0; }
function set(f, st) { if (f.st !== st) go(f, st); }

function resetRound(S) {
  S.f = [newF(300, 1), newF(660, -1)];
  S.time = 3600; S.phase = 'intro'; S.pt = 0; S.w = -1; S.stop = 0;
}
function newSim() {
  const S = { f: [], wins: [0, 0], round: 1, time: 3600, phase: 'intro', pt: 0, w: -1, stop: 0, ev: [] };
  resetRound(S);
  return S;
}

function pick(f, air) {
  const h = f.h, fwd = f.face > 0 ? (h & R) : (h & L), kick = f.buf === K;
  if (air) return kick ? 'ak' : 'ap';
  if (h & D) return kick ? 'sw' : 'up';
  if (fwd) return kick ? 'rh' : 'hp';
  return kick ? 'kk' : 'jab';
}
function startAtk(S, f, id) {
  const a = A[id];
  f.st = 'atk'; f.atk = id; f.t = 0; f.hit = 0; f.canc = 0; f.cr = a.cr ? 1 : 0;
  if (!a.air) f.vx = 0;
  S.ev.push({ k: 'sw', x: f.x });
}

function land(S, f) {
  if (f.st === 'fall') { go(f, 'down'); f.vx = 0; S.ev.push({ k: 'thud', x: f.x }); }
  else if (f.st === 'jump' || (f.st === 'atk' && A[f.atk].air)) { go(f, 'idle'); f.vx = 0; f.chain = 0; f.cr = 0; }
}

function upd(S, f, o) {
  const free = f.st === 'idle' || f.st === 'walk' || f.st === 'crouch';
  if (free && o.x !== f.x) f.face = o.x > f.x ? 1 : -1;
  const h = f.h, Lb = h & L, Rb = h & R, Ub = h & U, Db = h & D;
  const back = f.face > 0 ? Lb : Rb;
  if (f.bt > 0) { f.bt--; if (!f.bt) f.buf = 0; }
  if (f.inv > 0) f.inv--;
  f.t++;
  f.gd = '';
  switch (f.st) {
    case 'idle': case 'walk': case 'crouch':
      if (f.buf) { startAtk(S, f, pick(f, false)); f.buf = 0; f.bt = 0; }
      else if ((f.p & U) || (Ub && !(f.ph & U))) {
        f.vy = 15.5; f.vx = ((Rb ? 1 : 0) - (Lb ? 1 : 0)) * 4; f.cr = 0; go(f, 'jump');
      } else if (Db) {
        set(f, 'crouch'); f.vx = 0; f.cr = 1; if (back) f.gd = 'C';
      } else {
        f.cr = 0;
        const dx = (Rb ? 1 : 0) - (Lb ? 1 : 0);
        if (dx) { f.vx = dx * (dx === f.face ? 3.6 : 2.6); set(f, 'walk'); }
        else { f.vx = 0; set(f, 'idle'); }
        if (back) f.gd = 'S';
      }
      break;
    case 'jump':
      if (f.buf) { startAtk(S, f, pick(f, true)); f.buf = 0; f.bt = 0; }
      break;
    case 'atk': {
      const a = A[f.atk], t = f.t;
      if (!a.air) { if (a.lunge && t < a.s) f.vx = f.face * a.lunge; else f.vx = 0; }
      if (!a.air && t >= a.s + a.a && f.canc && f.buf && f.chain < 3) {
        f.chain++; startAtk(S, f, pick(f, false)); f.buf = 0; f.bt = 0;
      } else if (t >= a.s + a.a + a.r) {
        f.chain = 0;
        if (a.air) go(f, 'jump'); else go(f, 'idle');
      }
      break;
    }
    case 'hurt': case 'block':
      f.vx *= 0.85; if (Math.abs(f.vx) < 0.2) f.vx = 0;
      if (f.t >= f.stun) { go(f, 'idle'); f.combo = 0; f.chain = 0; }
      break;
    case 'down':
      f.vx = 0;
      if (!f.ko && f.t >= 36) { go(f, 'getup'); f.inv = 18; }
      break;
    case 'getup':
      f.vx = 0;
      if (f.t >= 18) { go(f, 'idle'); f.combo = 0; f.chain = 0; }
      break;
  }
  f.x += f.vx;
  if (f.x < 40) { f.x = 40; f.vx = 0; } else if (f.x > W - 40) { f.x = W - 40; f.vx = 0; }
  if (f.vy !== 0 || f.y > 0) {
    f.vy -= G; f.y += f.vy;
    if (f.y <= 0) { f.y = 0; f.vy = 0; land(S, f); }
  }
}

function pushApart(S) {
  const a = S.f[0], b = S.f[1];
  const ok = function (f) { return f.y < 45 && f.st !== 'fall' && f.st !== 'down'; };
  if (ok(a) && ok(b)) {
    const d = b.x - a.x, ad = Math.abs(d);
    if (ad < 52) {
      const s = d >= 0 ? 1 : -1, push = (52 - ad) / 2;
      a.x -= s * push; b.x += s * push;
    }
  }
  a.x = Math.max(40, Math.min(W - 40, a.x));
  b.x = Math.max(40, Math.min(W - 40, b.x));
}

function applyHit(S, f, o) {
  const a = A[f.atk];
  f.hit = 1;
  const dir = o.x >= f.x ? 1 : -1;
  const front = (f.x - o.x) * o.face > 0;
  const gtype = o.gd || (o.st === 'block' ? o.bg : '');
  let blocked = false;
  if (gtype && o.y === 0 && front) {
    if (gtype === 'S' && (a.lvl === 'H' || a.lvl === 'M')) blocked = true;
    if (gtype === 'C' && (a.lvl === 'M' || a.lvl === 'L')) blocked = true;
  }
  const cx = f.x + f.face * (a.x1 - 10), cy = GY - (f.y + (a.y0 + a.y1) / 2);
  if (blocked) {
    o.hp = Math.max(1, o.hp - Math.max(1, Math.round(a.dmg * 0.15)));
    go(o, 'block'); o.stun = 11; o.vx = dir * a.kb * 0.8; o.bg = gtype; o.cr = gtype === 'C' ? 1 : 0;
    S.ev.push({ k: 'blk', x: cx, y: cy });
    S.stop = Math.max(S.stop, 2);
  } else {
    o.combo++;
    const sc = Math.max(0.5, 1 - 0.1 * (o.combo - 1));
    o.hp -= Math.max(1, Math.round(a.dmg * sc));
    f.canc = 1; o.chain = 0; o.cr = 0; o.buf = 0; o.bt = 0;
    const air = o.y > 0;
    if (o.hp <= 0) { o.hp = 0; o.ko = 1; }
    if (a.fly || air || o.ko) {
      go(o, 'fall');
      o.vy = o.ko ? 10 : (a.fly ? 9 : 7);
      o.vx = dir * (a.fly ? 4 : a.kb * 0.7);
    } else {
      go(o, 'hurt'); o.stun = a.stun; o.vx = dir * a.kb;
    }
    S.ev.push({ k: 'hit', x: cx, y: cy, big: (a.dmg >= 11 || a.fly) ? 1 : 0 });
    S.stop = Math.max(S.stop, a.hs);
    if (o.ko) { S.ev.push({ k: 'ko', x: o.x, y: GY - 80 }); S.stop = 14; }
  }
}

function resolveHits(S) {
  const res = [];
  for (let i = 0; i < 2; i++) {
    const f = S.f[i], o = S.f[1 - i];
    if (f.st !== 'atk' || f.hit) continue;
    const a = A[f.atk];
    if (f.t < a.s || f.t >= a.s + a.a) continue;
    if (o.st === 'fall' || o.st === 'down' || o.st === 'getup' || o.inv > 0) continue;
    const ax0 = f.face > 0 ? f.x + a.x0 : f.x - a.x1, ax1 = f.face > 0 ? f.x + a.x1 : f.x - a.x0;
    const ay0 = f.y + a.y0, ay1 = f.y + a.y1;
    const top = o.y + (o.cr ? 95 : 160);
    if (ax1 > o.x - 20 && ax0 < o.x + 20 && ay1 > o.y && ay0 < top) res.push(i);
  }
  for (let j = 0; j < res.length; j++) applyHit(S, S.f[res[j]], S.f[1 - res[j]]);
}

function endRound(S) {
  const a = S.f[0], b = S.f[1];
  let w = -1;
  if (a.hp > b.hp) w = 0; else if (b.hp > a.hp) w = 1;
  S.w = w; if (w >= 0) S.wins[w]++;
  S.phase = 'over'; S.pt = 0;
}

function step(S, i0, i1) {
  S.ev = [];
  const ins = [i0, i1], live = S.phase === 'fight';
  for (let k = 0; k < 2; k++) {
    const f = S.f[k], inp = live ? ins[k] : { h: 0, p: 0 };
    f.h = inp.h | 0; f.p |= inp.p | 0;
    if (inp.p & (P | K)) { f.buf = (inp.p & K) ? K : P; f.bt = 8; }
  }
  if (S.stop > 0) { S.stop--; return; }
  upd(S, S.f[0], S.f[1]);
  upd(S, S.f[1], S.f[0]);
  pushApart(S);
  resolveHits(S);
  for (let k = 0; k < 2; k++) { S.f[k].ph = S.f[k].h; S.f[k].p = 0; }
  S.pt++;
  if (S.phase === 'intro') {
    if (S.pt >= 110) { S.phase = 'fight'; S.pt = 0; }
  } else if (S.phase === 'fight') {
    S.time--;
    if (S.f[0].hp <= 0 || S.f[1].hp <= 0 || S.time <= 0) endRound(S);
  } else if (S.phase === 'over') {
    if (S.pt >= 170) {
      if (S.wins[0] >= 2 || S.wins[1] >= 2) { S.phase = 'match'; S.pt = 0; }
      else { S.round++; resetRound(S); }
    }
  } else if (S.phase === 'match') {
    if (S.pt >= 360) { S.wins = [0, 0]; S.round = 1; resetRound(S); }
  }
}

function r1(n) { return Math.round(n * 10) / 10; }
function snap(S) {
  return {
    f: S.f.map(function (f) {
      return { x: r1(f.x), y: r1(f.y), face: f.face, hp: f.hp, st: f.st, t: f.t, atk: f.atk,
        gd: f.gd, combo: f.combo, cr: f.cr, ko: f.ko };
    }),
    phase: S.phase, pt: S.pt, round: S.round, wins: S.wins, time: S.time, w: S.w, stop: S.stop, ev: S.ev
  };
}

// Простой бот
function mkAI() { return { t: 0, mode: 'app', press: 0, sub: 0 }; }
function aiStep(ai, S, k) {
  const me = S.f[k], op = S.f[1 - k];
  const d = Math.abs(op.x - me.x);
  const toward = op.x > me.x ? R : L, away = op.x > me.x ? L : R;
  let h = 0, p = 0;
  ai.t--;
  if (ai.t <= 0) {
    ai.t = 10 + Math.floor(Math.random() * 18);
    ai.press = 0; ai.sub = Math.random();
    if (d > 170) ai.mode = 'app';
    else {
      const r = Math.random();
      ai.mode = r < 0.45 ? 'atk' : r < 0.7 ? 'grd' : r < 0.85 ? 'bck' : 'jmp';
    }
  }
  if (op.st === 'atk' && d < 150 && Math.random() < 0.06) ai.mode = 'grd';
  switch (ai.mode) {
    case 'app': h = toward; if (d <= 170) ai.t = 0; break;
    case 'atk':
      if (d > 130) h = toward;
      if (!ai.press && d < 135 && me.st !== 'atk') {
        ai.press = 1; p = ai.sub < 0.5 ? P : K;
        if (ai.sub < 0.15) h |= toward; else if (ai.sub > 0.88) h |= D;
      }
      break;
    case 'grd': h = away | (ai.sub < 0.3 ? D : 0); break;
    case 'bck': h = away; break;
    case 'jmp':
      if (!ai.press) { ai.press = 1; p = U; h = U | toward; }
      break;
  }
  return { h: h, p: p };
}

const Sim = { W: W, H: H, GY: GY, A: A, B: { L: L, R: R, U: U, D: D, P: P, K: K },
  newSim: newSim, step: step, snap: snap, mkAI: mkAI, aiStep: aiStep };
if (typeof module !== 'undefined' && module.exports) module.exports = Sim;
root.Sim = Sim;
})(typeof window !== 'undefined' ? window : globalThis);
