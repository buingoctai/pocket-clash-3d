// Hệ thống 4 góc nhìn: POV, Trên cao, Tự do (Orbit), Action Cam – chuyển đổi mượt.
import * as THREE from 'three';
import { R, HL, HW, POCKETS } from './constants.js';

export const CAM_MODES = ['pov', 'top', 'orbit', 'action'];
export const CAM_NAMES = { pov: 'POV', top: 'Trên cao', orbit: 'Tự do', action: 'Action' };

export class CameraRig {
  constructor(camera, dom) {
    this.cam = camera; this.dom = dom;
    this.mode = 'pov';
    this.actionEnabled = true;
    this.pos = new THREE.Vector3(0, 2, 2.4);
    this.look = new THREE.Vector3(0, 0, 0);
    this.goalPos = this.pos.clone(); this.goalLook = this.look.clone();
    this.orbit = { yaw: 0.6, pitch: 0.75, dist: 3.1 };
    this.cine = null;           // {pos, look, until}
    this.lobby = false;
    this.t = 0;
    this.dragging = false;
    dom.addEventListener('contextmenu', (e) => e.preventDefault());
    dom.addEventListener('pointerdown', (e) => {
      if (e.button === 2) { this.dragging = true; this.lx = e.clientX; this.ly = e.clientY; dom.setPointerCapture(e.pointerId); }
    });
    dom.addEventListener('pointermove', (e) => {
      if (!this.dragging) return;
      this.orbit.yaw -= (e.clientX - this.lx) * 0.006;
      this.orbit.pitch = Math.max(0.12, Math.min(1.5, this.orbit.pitch + (e.clientY - this.ly) * 0.005));
      this.lx = e.clientX; this.ly = e.clientY;
      if (this.mode !== 'orbit') this.setMode('orbit');
    });
    dom.addEventListener('pointerup', (e) => { if (e.button === 2) this.dragging = false; });
    dom.addEventListener('wheel', (e) => {
      e.preventDefault();
      this.orbit.dist = Math.max(0.8, Math.min(6, this.orbit.dist * (1 + Math.sign(e.deltaY) * 0.08)));
      if (this.mode !== 'orbit') this.setMode('orbit');
    }, { passive: false });
  }
  setMode(m) { if (CAM_MODES.includes(m)) { this.mode = m; this.onMode && this.onMode(m); } }
  cycle() { this.setMode(CAM_MODES[(CAM_MODES.indexOf(this.mode) + 1) % CAM_MODES.length]); }

  // Kích hoạt cảnh quay cận khi bi gần lỗ trong cú đánh quyết định
  cinematic(ball, pocket, duration = 1.6) {
    if (!this.actionEnabled) return;
    const p = POCKETS[pocket];
    const dir = new THREE.Vector3(ball.x - p.x, 0, ball.z - p.z);
    if (dir.lengthSq() < 1e-6) dir.set(0, 0, 1);
    dir.normalize();
    const pos = new THREE.Vector3(p.x, 0, p.z).addScaledVector(dir, 0.55).add(new THREE.Vector3(0, 0.3, 0));
    this.cine = { pos, look: new THREE.Vector3(p.x, 0.02, p.z), until: this.t + duration };
  }
  clearCine() { this.cine = null; }

  update(dt, ctx) {
    this.t += dt;
    const fov = this.cam.fov * Math.PI / 180, asp = this.cam.aspect;
    const cue = ctx.cueBall;
    if (this.lobby) {
      const a = this.t * 0.12;
      this.goalPos.set(Math.sin(a) * 3.0, 1.5, Math.cos(a) * 3.0); this.goalLook.set(0, 0, 0);
    } else if (this.cine && this.t < this.cine.until) {
      this.goalPos.copy(this.cine.pos); this.goalLook.copy(this.cine.look);
    } else {
      this.cine = null;
      switch (this.mode) {
        case 'pov': {
          const d = ctx.aimDir; const th = ctx.elev * Math.PI / 180;
          const back = ctx.moving ? 1.0 : 0.85 + ctx.elev * 0.006;
          const h = ctx.moving ? 0.6 : Math.min(1.5, 0.3 + back * Math.tan(th) * 0.9);
          const side = ctx.moving ? 0 : Math.min(0.22, ctx.elev * 0.005);
          this.goalPos.set(cue.x - d.x * back - d.z * side, h, cue.z - d.z * back + d.x * side);
          this.goalLook.set(cue.x + d.x * 0.6, 0.0, cue.z + d.z * 0.6);
          break;
        }
        case 'top': {
          const needW = HL + 0.35, needH = HW + 0.3;
          const dist = Math.max(needH / Math.tan(fov / 2), needW / (Math.tan(fov / 2) * asp));
          this.goalPos.set(0, dist, 0.001); this.goalLook.set(0, 0, 0);
          break;
        }
        case 'orbit': {
          const o = this.orbit;
          this.goalPos.set(Math.sin(o.yaw) * Math.cos(o.pitch) * o.dist, Math.sin(o.pitch) * o.dist, Math.cos(o.yaw) * Math.cos(o.pitch) * o.dist);
          this.goalLook.set(0, 0, 0);
          break;
        }
        case 'action': {
          // góc chuyền hình: phía sau bi cái, cao vừa phải, hướng về hướng đánh
          const d = ctx.aimDir; const back = ctx.moving ? 1.5 : 0.85;
          const h = ctx.moving ? 1.1 : 0.55;
          const px = THREE.MathUtils.clamp(cue.x - d.x * back, -HL - 0.5, HL + 0.5), pz = THREE.MathUtils.clamp(cue.z - d.z * back, -HW - 0.6, HW + 0.6);
          this.goalPos.set(px, h, pz);
          this.goalLook.set(cue.x + d.x * 0.6, 0, cue.z + d.z * 0.6);
          if (ctx.moving) this.goalLook.set(cue.x * 0.5 + d.x * 0.3, 0, cue.z * 0.5 + d.z * 0.3);
          break;
        }
      }
    }
    const k = 1 - Math.exp(-dt * (this.cine ? 4 : 5));
    this.pos.lerp(this.goalPos, k); this.look.lerp(this.goalLook, k);
    this.cam.position.copy(this.pos);
    this.cam.lookAt(this.look);
  }
}
