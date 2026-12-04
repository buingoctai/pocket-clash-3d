// Động lực học bi-a 2D có xoáy (ωx, ωy, ωz) và bật nhảy theo trục đứng.
import { R, HL, HW, G, POCKETS, MAX_SPEED } from './constants.js';

const MU_SLIDE = 0.2;      // ma sát trượt bi-nỉ
const ROLL_DECEL = 0.17;   // lực cản lăn (m/s²)
const ROLL_DRAG = 0.16;    // cản theo vận tốc (1/s)
const E_BALL = 0.93;
const E_CUSHION = 0.80;
const MU_CUSHION = 0.14;
const SPIN_DECAY = 1.1;
export const STEP = 1 / 480;

export function createBall(id, x = 0, z = 0) {
  return { id, x, y: R, z, vx: 0, vy: 0, vz: 0, wx: 0, wy: 0, wz: 0,
    state: 'play', pocket: -1, sink: 0 };
}

export class World {
  constructor(balls) {
    this.balls = balls;       // mảng 16 bi (index = id)
    this.log = [];            // sự kiện của cú đánh hiện tại
    this.onEvent = null;      // callback âm thanh/hiệu ứng
    this.t = 0;
    this.cueContact = false;
  }
  resetLog() { this.log = []; this.cueContact = false; this.t = 0; }
  emit(ev) { ev.t = this.t; this.log.push(ev); if (this.onEvent) this.onEvent(ev); }

  isMoving() {
    for (const b of this.balls) {
      if (b.state !== 'play') continue;
      if (b.vx || b.vz || b.vy || b.y > R + 1e-4) return true;
      const ux = b.wz * R, uz = b.wx * R;
      if (Math.abs(ux) > 1e-3 || Math.abs(uz) > 1e-3) return true;
    }
    return false;
  }

  step(dt = STEP) {
    this.t += dt;
    const balls = this.balls;
    for (const b of balls) if (b.state === 'play') this.integrate(b, dt);
    for (let i = 0; i < balls.length; i++) {
      const a = balls[i]; if (a.state !== 'play') continue;
      for (let j = i + 1; j < balls.length; j++) {
        const c = balls[j]; if (c.state !== 'play') continue;
        this.collide(a, c);
      }
    }
    for (const b of balls) if (b.state === 'play') { this.cushions(b); this.pockets(b); }
  }

  integrate(b, dt) {
    const airborne = b.y > R + 1e-5 || b.vy > 1e-6;
    if (airborne) {
      b.vy -= G * dt;
      b.y += b.vy * dt;
      b.x += b.vx * dt; b.z += b.vz * dt;
      if (b.y <= R) {
        b.y = R;
        const vin = -b.vy;
        if (vin > 0.4) { b.vy = vin * 0.3; this.emit({ type: 'bounce', id: b.id, speed: vin }); }
        else b.vy = 0;
      }
      return;
    }
    b.y = R; b.vy = 0;
    const ux = b.vx + b.wz * R, uz = b.vz - b.wx * R;
    const um = Math.hypot(ux, uz);
    if (um > 2e-3) {
      const a = MU_SLIDE * G;
      const scale = Math.min(1, um / (3.5 * a * dt));
      const ax = -a * scale * ux / um, az = -a * scale * uz / um;
      b.vx += ax * dt; b.vz += az * dt;
      b.wz += 2.5 * ax * dt / R; b.wx += -2.5 * az * dt / R;
    } else {
      const sp = Math.hypot(b.vx, b.vz);
      if (sp > 0) {
        const d = (ROLL_DECEL + ROLL_DRAG * sp) * dt;
        const k = sp <= d ? 0 : (sp - d) / sp;
        b.vx *= k; b.vz *= k;
      }
      b.wz = -b.vx / R; b.wx = b.vz / R;
    }
    b.wy *= Math.max(0, 1 - SPIN_DECAY * dt);
    if (Math.abs(b.wy) < 0.05) b.wy = 0;
    if (Math.hypot(b.vx, b.vz) < 0.004 && um <= 2e-3) { b.vx = b.vz = 0; b.wx = b.wz = 0; }
    b.x += b.vx * dt; b.z += b.vz * dt;
  }

  collide(a, c) {
    const dx = c.x - a.x, dz = c.z - a.z;
    const d2 = dx * dx + dz * dz, dy = a.y - c.y;
    const m2 = 4 * R * R - dy * dy;              // va chạm 3D khi một bi đang bật nhảy
    if (m2 <= 0 || d2 >= m2 || d2 === 0) return;
    const min = Math.sqrt(m2);
    const d = Math.sqrt(d2), nx = dx / d, nz = dz / d;
    const pen = (min - d) / 2;
    a.x -= nx * pen; a.z -= nz * pen; c.x += nx * pen; c.z += nz * pen;
    const rel = (a.vx - c.vx) * nx + (a.vz - c.vz) * nz;
    if (rel <= 0) return;
    const j = (1 + E_BALL) / 2 * rel;
    a.vx -= j * nx; a.vz -= j * nz; c.vx += j * nx; c.vz += j * nz;
    // ma sát tiếp tuyến nhỏ giữa hai bi -> chuyển xoáy ngang (throw)
    const tx = -nz, tz = nx;
    const slip = (a.vx - c.vx) * tx + (a.vz - c.vz) * tz - R * (a.wy + c.wy);
    const jt = Math.max(-0.06 * j, Math.min(0.06 * j, -slip * 0.25));
    a.vx += jt * tx; a.vz += jt * tz; c.vx -= jt * tx; c.vz -= jt * tz;
    a.wy -= 2.5 * jt / R; c.wy -= 2.5 * jt / R;
    if ((a.id === 0 || c.id === 0) && !this.cueContact) {
      this.cueContact = true;
      this.emit({ type: 'first', ball: a.id === 0 ? c.id : a.id });
    }
    this.emit({ type: 'ball', a: a.id, b: c.id, speed: rel });
  }

  nearMouth(x, z) {
    for (const p of POCKETS) if (Math.hypot(x - p.x, z - p.z) < p.mouth) return true;
    return false;
  }

  cushions(b) {
    const lx = HL - R, lz = HW - R;
    const inMouth = this.nearMouth(b.x, b.z);
    const wall = (nx, nz, over) => {
      // nx,nz: pháp tuyến hướng vào trong bàn
      b.x += nx * over; b.z += nz * over;
      const vn = b.vx * nx + b.vz * nz;
      if (vn >= 0) return;
      const tx = nz, tz = -nx;
      const vt = b.vx * tx + b.vz * tz;
      const ut = vt - R * b.wy;
      const maxJ = MU_CUSHION * (1 + E_CUSHION) * -vn;
      const jt = Math.max(-maxJ, Math.min(maxJ, -ut / 3.5));
      const e = -vn < 0.15 ? 0.5 : E_CUSHION;
      const nvn = -vn * e;
      const nvt = vt + jt;
      b.vx = nvn * nx + nvt * tx; b.vz = nvn * nz + nvt * tz;
      b.wy += -2.5 * jt / R;
      // ép bi đang bật nhẹ lên khi chạm băng mạnh (tạo cảm giác thật)
      this.emit({ type: 'cushion', id: b.id, speed: -vn });
    };
    if (!inMouth) {
      if (b.x < -lx) wall(1, 0, -lx - b.x);
      else if (b.x > lx) wall(-1, 0, b.x - lx);
      if (b.z < -lz) wall(0, 1, -lz - b.z);
      else if (b.z > lz) wall(0, -1, b.z - lz);
    } else {
      const ox = HL + 0.05 - R, oz = HW + 0.05 - R;
      if (b.x < -ox) wall(1, 0, -ox - b.x);
      else if (b.x > ox) wall(-1, 0, b.x - ox);
      if (b.z < -oz) wall(0, 1, -oz - b.z);
      else if (b.z > oz) wall(0, -1, b.z - oz);
    }
  }

  pockets(b) {
    if (b.y > R * 1.6) return;
    for (let i = 0; i < POCKETS.length; i++) {
      const p = POCKETS[i];
      if (Math.hypot(b.x - p.x, b.z - p.z) < p.capture) {
        b.state = 'pocketed'; b.pocket = i; b.sink = 0;
        this.emit({ type: 'pocket', id: b.id, pocket: i, speed: Math.hypot(b.vx, b.vz) });
        return;
      }
    }
  }
}

// Áp dụng cú đánh cơ: angle (rad, hướng ngang), power 0..1, (a,b) điểm chạm [-1,1]*R, elev độ
export function applyShot(world, { angle, power, a, b, elev }) {
  const cue = world.balls[0];
  const th = (elev * Math.PI) / 180;
  const v0 = Math.max(0.05, power) * MAX_SPEED;
  const d = { x: Math.cos(angle), z: Math.sin(angle) };
  const right = { x: -d.z, y: 0, z: d.x };           // d × up
  const s = Math.sqrt(Math.max(0, 1 - a * a - b * b));
  // vị trí chạm (đơn vị R), xung lượng J
  const r = { x: (a * right.x - s * d.x) * R, y: b * R, z: (a * right.z - s * d.z) * R };
  const J = { x: v0 * Math.cos(th) * d.x, y: -v0 * Math.sin(th), z: v0 * Math.cos(th) * d.z };
  const I = 0.4 * R * R;
  cue.wx = (r.y * J.z - r.z * J.y) / I;
  cue.wy = (r.z * J.x - r.x * J.z) / I;
  cue.wz = (r.x * J.y - r.y * J.x) / I;
  cue.vx = J.x; cue.vz = J.z; cue.vy = 0;
  // Nhảy bi: nâng cơ cao + lực mạnh
  if (elev >= 30 && power > 0.5) {
    const k = Math.min(1, (power - 0.5) / 0.15) * Math.min(1, (elev - 30) / 10);
    cue.vy = 0.5 * v0 * Math.sin(th) * k;
    if (cue.vy > 0) cue.y = R + 1e-4;
  }
  world.emit({ type: 'cuehit', power, speed: v0 });
}

export function runUntilStill(world, maxTime = 30) {
  let n = 0; const max = Math.round(maxTime / STEP);
  while (world.isMoving() && n++ < max) world.step();
  return n * STEP;
}

export function cloneBalls(balls) { return balls.map((b) => ({ ...b })); }
export function restoreBalls(balls, snap) { snap.forEach((s, i) => Object.assign(balls[i], s)); }
