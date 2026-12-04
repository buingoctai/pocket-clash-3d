// Đối thủ AI 3 cấp độ: tính góc ăn bi, mô phỏng thử bằng vật lý, thêm sai số theo độ khó.
import { R, HL, HW, POCKETS, HEAD_X, FOOT } from './constants.js';
import { World, applyShot, runUntilStill, cloneBalls } from './physics.js';
import { legalTargets, evaluateShot } from './rules.js';

const SIGMA = { easy: 0.075, medium: 0.022, hard: 0.005 };   // sai số góc (rad)

function segDist(px, pz, ax, az, bx, bz) {
  const dx = bx - ax, dz = bz - az, l2 = dx * dx + dz * dz;
  let t = l2 ? ((px - ax) * dx + (pz - az) * dz) / l2 : 0;
  t = Math.max(0, Math.min(1, t));
  return Math.hypot(px - (ax + t * dx), pz - (az + t * dz));
}

function clear(balls, ax, az, bx, bz, ignore) {
  for (const o of balls) {
    if (o.state !== 'play' || ignore.includes(o.id)) continue;
    if (segDist(o.x, o.z, ax, az, bx, bz) < 2 * R * 0.98) return false;
  }
  return true;
}

export function candidates(balls, st) {
  const cue = balls[0];
  const out = [];
  for (const t of legalTargets(balls, st)) {
    for (const p of POCKETS) {
      const dx = p.x - t.x, dz = p.z - t.z, dl = Math.hypot(dx, dz);
      const gx = t.x - (dx / dl) * 2 * R, gz = t.z - (dz / dl) * 2 * R;
      if (Math.abs(gx) > HL - R || Math.abs(gz) > HW - R) continue;
      const cx = gx - cue.x, cz = gz - cue.z, cl = Math.hypot(cx, cz);
      if (cl < 1e-3) continue;
      const cos = (cx * dx + cz * dz) / (cl * dl);
      if (cos < 0.25) continue;                       // góc cắt > ~75°
      if (!clear(balls, cue.x, cue.z, gx, gz, [0, t.id])) continue;
      if (!clear(balls, t.x, t.z, p.x, p.z, [0, t.id])) continue;
      out.push({ target: t.id, pocket: p, angle: Math.atan2(cz, cx), cl, dl,
        score: cos * 2 - (cl + dl) * 0.35 });
    }
  }
  return out.sort((a, b) => b.score - a.score);
}

function powerFor(c) {
  const dist = c.cl + c.dl;
  return Math.max(0.28, Math.min(0.85, 0.2 + dist * 0.22));
}

function simulate(balls, st, shot) {
  const sim = cloneBalls(balls);
  const w = new World(sim);
  w.resetLog();
  applyShot(w, shot);
  runUntilStill(w, 25);
  const res = evaluateShot(w.log, st, balls);
  let score = 0;
  if (res.winner === st.current) score += 1000;
  else if (res.winner !== null) score -= 1000;
  if (res.foul) score -= 300;
  else if (!res.switchTurn) score += 100;
  score += res.pottedIds.filter((i) => i !== 8).length * 20;
  return score;
}

export function chooseShot(balls, st, level, rng = Math.random) {
  const sigma = SIGMA[level] || SIGMA.medium;
  let shot = null;
  if (st.isBreak) {
    const rack = balls[1];
    const ang = Math.atan2(rack.z - balls[0].z, rack.x - balls[0].x);
    shot = { angle: ang, power: 1, a: 0, b: 0.15, elev: 0 };
  } else {
    const cands = candidates(balls, st);
    if (level === 'easy') {
      const c = cands.length ? cands[Math.min(cands.length - 1, Math.floor(rng() * Math.min(3, cands.length)))] : null;
      if (c) shot = { angle: c.angle, power: powerFor(c) * (0.85 + rng() * 0.3), a: 0, b: 0, elev: 0 };
    } else if (cands.length) {
      let best = -1e9;
      const top = cands.slice(0, level === 'hard' ? 6 : 3);
      for (const c of top) {
        const base = powerFor(c);
        const opts = level === 'hard'
          ? [[base, 0], [base, 0.3], [base * 0.8, -0.3], [Math.min(1, base * 1.25), 0]]
          : [[base, 0], [Math.min(1, base * 1.2), 0]];
        for (const [pw, bb] of opts) {
          const s = { angle: c.angle, power: Math.min(1, pw), a: 0, b: bb, elev: 0 };
          const sc = simulate(balls, st, s) + c.score;
          if (sc > best) { best = sc; shot = s; }
        }
      }
    }
    if (!shot) {                                   // phòng thủ: chạm nhẹ bi hợp lệ gần nhất
      const ts = legalTargets(balls, st);
      let bestS = -1e9;
      for (const t of ts) {
        const ang = Math.atan2(t.z - balls[0].z, t.x - balls[0].x);
        for (const pw of [0.35, 0.55]) {
          const s = { angle: ang, power: pw, a: 0, b: 0, elev: 0 };
          const sc = level === 'easy' ? rng() : simulate(balls, st, s);
          if (sc > bestS) { bestS = sc; shot = s; }
        }
      }
      if (!shot) shot = { angle: rng() * Math.PI * 2, power: 0.4, a: 0, b: 0, elev: 0 };
    }
  }
  const gauss = () => (rng() + rng() + rng() - 1.5) / 0.75;
  shot.angle += gauss() * sigma;
  shot.power = Math.max(0.1, Math.min(1, shot.power * (1 + gauss() * sigma * 1.5)));
  return shot;
}

// Chọn vị trí đặt bi cái khi được bi trong tay
export function chooseCuePlacement(balls, st, rng = Math.random) {
  let best = null, bestScore = -1e9;
  for (let i = 0; i < 30; i++) {
    const x = st.isBreak ? -HL + R + rng() * (HEAD_X + HL - R) : (rng() * 2 - 1) * (HL - 0.1);
    const z = (rng() * 2 - 1) * (HW - 0.08);
    if (!validCuePos(balls, x, z, st.isBreak)) continue;
    const tmp = cloneBalls(balls); tmp[0].x = x; tmp[0].z = z; tmp[0].state = 'play';
    const score = st.isBreak ? -Math.abs(z) : (candidates(tmp, st)[0]?.score ?? -5);
    if (score > bestScore) { bestScore = score; best = { x, z }; }
  }
  return best || { x: HEAD_X - 0.3, z: 0 };
}

export function validCuePos(balls, x, z, isBreak) {
  if (Math.abs(x) > HL - R || Math.abs(z) > HW - R) return false;
  if (isBreak && x > HEAD_X) return false;
  for (const o of balls) {
    if (o.id === 0 || o.state !== 'play') continue;
    if (Math.hypot(o.x - x, o.z - z) < 2 * R + 0.002) return false;
  }
  return true;
}
