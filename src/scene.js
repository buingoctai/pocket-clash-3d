// Dựng cảnh 3D: phòng chơi, bàn bida, 16 bi, cơ, cầu tay, đường ngắm.
import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { R, HL, HW, POCKETS, colorOf, groupOf } from './constants.js';

const RAIL_H = 0.05;

function canvasTex(w, h, draw, repeat) {
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8;
  if (repeat) { t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(repeat[0], repeat[1]); }
  return t;
}

export function ballTexture(id) {
  return canvasTex(1024, 512, (g, w, h) => {
    const col = id === 0 ? '#f7f5ee' : colorOf(id);
    const stripe = id > 8;
    g.fillStyle = stripe || id === 0 ? '#f7f5ee' : col; g.fillRect(0, 0, w, h);
    if (stripe) { g.fillStyle = col; g.fillRect(0, h * 0.27, w, h * 0.46); }
    if (id === 0) {
      g.fillStyle = '#d62828';
      for (const [u, v] of [[0, .5], [.25, .5], [.5, .5], [.75, .5], [.5, .08], [.5, .92]]) {
        g.beginPath(); g.arc(u * w, v * h, 11, 0, 7); g.fill();
        if (u === 0) { g.beginPath(); g.arc(w, v * h, 11, 0, 7); g.fill(); }
      }
    } else {
      for (const u of [0.25, 0.75]) {
        g.fillStyle = '#fbfaf5'; g.beginPath(); g.arc(u * w, h / 2, 54, 0, 7); g.fill();
        g.fillStyle = '#111'; g.font = 'bold 66px Arial'; g.textAlign = 'center'; g.textBaseline = 'middle';
        g.fillText(String(id), u * w, h / 2 + 4);
        if (id === 6 || id === 9) g.fillRect(u * w - 16, h / 2 + 36, 32, 5);
      }
    }
  });
}

export class Scene3D {
  constructor(canvas) {
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 0.85;
    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0x0b0f12);
    this.scene.fog = new THREE.Fog(0x0b0f12, 6, 14);
    const pm = new THREE.PMREMGenerator(this.renderer);
    this.scene.environment = pm.fromScene(new RoomEnvironment(), 0.04).texture;
    this.scene.environmentIntensity = 0.3;
    this.camera = new THREE.PerspectiveCamera(45, 1, 0.02, 40);
    this.camera.position.set(0, 2.2, 2.6);
    this.buildRoom();
    this.buildTable();
    this.buildBalls();
    this.buildCue();
    this.buildAimHelpers();
    this.buildMarkers();
    window.addEventListener('resize', () => this.resize());
    this.resize();
  }

  resize() {
    const w = window.innerWidth, h = window.innerHeight;
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h; this.camera.updateProjectionMatrix();
  }

  buildRoom() {
    const s = this.scene;
    const floorTex = canvasTex(512, 512, (g, w, h) => {
      for (let i = 0; i < 8; i++) {
        g.fillStyle = `hsl(28, 35%, ${16 + (i % 3) * 3}%)`; g.fillRect(0, (i * h) / 8, w, h / 8 - 2);
        g.fillStyle = 'rgba(0,0,0,.25)'; g.fillRect(0, (i * h) / 8 + h / 8 - 2, w, 2);
      }
    }, [5, 5]);
    const floor = new THREE.Mesh(new THREE.PlaneGeometry(14, 14),
      new THREE.MeshStandardMaterial({ map: floorTex, roughness: 0.6, metalness: 0.05 }));
    floor.rotation.x = -Math.PI / 2; floor.position.y = -0.82; floor.receiveShadow = true; s.add(floor);
    const wallMat = new THREE.MeshStandardMaterial({ color: 0x1a1512, roughness: 0.9 });
    for (const [x, z, ry] of [[0, -5, 0], [0, 5, Math.PI], [-6, 0, Math.PI / 2], [6, 0, -Math.PI / 2]]) {
      const w = new THREE.Mesh(new THREE.PlaneGeometry(12, 6), wallMat);
      w.position.set(x, 2.1, z); w.rotation.y = ry; s.add(w);
    }
    // Đèn chùm phía trên bàn
    const lamp = new THREE.Group();
    const shade = new THREE.Mesh(new THREE.BoxGeometry(2.0, 0.08, 0.38),
      new THREE.MeshStandardMaterial({ color: 0x0f3b2c, roughness: 0.4, metalness: 0.4 }));
    lamp.add(shade);
    const glow = new THREE.Mesh(new THREE.PlaneGeometry(1.9, 0.3),
      new THREE.MeshBasicMaterial({ color: 0xfff1cc }));
    glow.rotation.x = Math.PI / 2; glow.position.y = -0.045; lamp.add(glow);
    lamp.position.set(0, 1.55, 0); s.add(lamp);
    this.lamp = lamp;
    s.add(new THREE.HemisphereLight(0xcfe8ff, 0x3a2a1a, 0.3));
    for (const x of [-0.6, 0.6]) {
      const sp = new THREE.SpotLight(0xfff0d6, 7, 6, 0.85, 0.7, 1.6);
      sp.position.set(x, 1.5, 0); sp.target.position.set(x, 0, 0);
      sp.castShadow = true; sp.shadow.mapSize.set(2048, 2048); sp.shadow.bias = -0.0004;
      sp.shadow.camera.near = 0.5; sp.shadow.camera.far = 4;
      s.add(sp, sp.target);
    }
  }

  buildTable() {
    const t = new THREE.Group(); this.table = t; this.scene.add(t);
    const cloth = canvasTex(512, 512, (g, w, h) => {
      g.fillStyle = '#0d5f42'; g.fillRect(0, 0, w, h);
      for (let i = 0; i < 9000; i++) {
        g.fillStyle = `rgba(${Math.random() > .5 ? '255,255,255' : '0,0,0'},${Math.random() * 0.05})`;
        g.fillRect(Math.random() * w, Math.random() * h, 1.5, 1.5);
      }
    }, [6, 3]);
    const felt = new THREE.MeshStandardMaterial({ map: cloth, roughness: 0.95, metalness: 0 });
    const wood = new THREE.MeshStandardMaterial({ color: 0x4a2a17, roughness: 0.35, metalness: 0.1 });
    const rubber = new THREE.MeshStandardMaterial({ color: 0x0f6a49, roughness: 0.85 });
    const W = HL * 2 + 0.34, D = HW * 2 + 0.34;
    const bed = new THREE.Mesh(new THREE.PlaneGeometry(HL * 2 + 0.2, HW * 2 + 0.2), felt);
    bed.rotation.x = -Math.PI / 2; bed.receiveShadow = true; t.add(bed);
    // Khung gỗ óc chó
    const fw = 0.17;
    const box = (w, h, d, x, y, z, m = wood) => { const b = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m); b.position.set(x, y, z); b.castShadow = b.receiveShadow = true; t.add(b); return b; };
    box(W, 0.07, fw, 0, 0.012, -(HW + 0.1 + fw / 2 - 0.0)); box(W, 0.07, fw, 0, 0.012, HW + 0.1 + fw / 2);
    box(fw, 0.07, D, -(HL + 0.1 + fw / 2), 0.012, 0); box(fw, 0.07, D, HL + 0.1 + fw / 2, 0.012, 0);
    // Thân bàn + chân
    box(W + 0.34, 0.5, D + 0.34, 0, -0.27, 0, new THREE.MeshStandardMaterial({ color: 0x2b170c, roughness: 0.5 }));
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) box(0.2, 0.62, 0.2, sx * (W / 2 - 0.1), -0.55, sz * (D / 2 - 0.1), wood);
    // Băng cao su (6 đoạn, chừa miệng lỗ)
    const seg = (len, horizontal, cx, cz, dirSign) => {
      const sh = new THREE.Shape();
      sh.moveTo(-len / 2 - 0.045, 0); sh.lineTo(len / 2 + 0.045, 0);
      sh.lineTo(len / 2 - 0.012, RAIL_H * 0.9); sh.lineTo(-len / 2 + 0.012, RAIL_H * 0.9); sh.closePath();
      const g = new THREE.ExtrudeGeometry(sh, { depth: 0.1, bevelEnabled: false });
      g.translate(0, 0, 0);
      const m = new THREE.Mesh(g, rubber); m.castShadow = true; m.receiveShadow = true;
      // extrude theo +z (độ dày 0.1); đỉnh mũi băng ở z=0
      if (horizontal) { m.position.set(cx, 0, cz); m.rotation.y = dirSign > 0 ? 0 : Math.PI; }
      else { m.position.set(cx, 0, cz); m.rotation.y = dirSign > 0 ? -Math.PI / 2 : Math.PI / 2; }
      t.add(m);
    };
    const gapC = 0.082, gapS = 0.062;
    const longLen = HL - gapC - gapS, longC = (HL + gapC + gapS) / 2 - 0.0;
    const lc = (gapS + HL - gapC) / 2;
    for (const sx of [-1, 1]) {
      seg(longLen, true, sx * lc, -HW, -1);   // thân băng hướng ra ngoài bàn
      seg(longLen, true, sx * lc, HW, 1);
    }
    const shortLen = 2 * (HW - gapC);
    seg(shortLen, false, -HL, 0, 1); seg(shortLen, false, HL, 0, -1);
    // Chấm ngắm (diamond)
    const dia = new THREE.MeshStandardMaterial({ color: 0xf2e8c8, roughness: 0.3 });
    const dg = new THREE.CylinderGeometry(0.009, 0.009, 0.004, 16);
    for (let i = 1; i < 8; i++) {
      if (i === 4) continue;
      for (const sz of [-1, 1]) { const m = new THREE.Mesh(dg, dia); m.position.set(-HL + (i * 2 * HL) / 8, 0.0625, sz * (HW + 0.1 + fw / 2)); t.add(m); }
    }
    for (let i = 1; i < 4; i++) for (const sx of [-1, 1]) { const m = new THREE.Mesh(dg, dia); m.position.set(sx * (HL + 0.1 + fw / 2), 0.0625, -HW + (i * 2 * HW) / 4); t.add(m); }
    // Lỗ: hố tối + vành kim loại
    const hole = new THREE.MeshBasicMaterial({ color: 0x020202 });
    const ring = new THREE.MeshStandardMaterial({ color: 0x9a8a5a, roughness: 0.3, metalness: 0.9 });
    for (const p of POCKETS) {
      const r = p.type === 'corner' ? 0.062 : 0.052;
      const h = new THREE.Mesh(new THREE.CircleGeometry(r, 32), hole);
      const pos = new THREE.Vector3(p.x * (p.type === 'corner' ? 1.015 : 1), 0.003, p.z * 1.02);
      h.rotation.x = -Math.PI / 2; h.position.copy(pos); t.add(h);
      const tor = new THREE.Mesh(new THREE.TorusGeometry(r + 0.004, 0.006, 8, 32), ring);
      tor.rotation.x = Math.PI / 2; tor.position.copy(pos).setY(0.01); t.add(tor);
    }
    // Chấm đầu/cuối bàn
    const dot = new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.35 });
    for (const x of [-0.635, 0.635]) { const m = new THREE.Mesh(new THREE.CircleGeometry(0.006, 12), dot); m.rotation.x = -Math.PI / 2; m.position.set(x, 0.001, 0); t.add(m); }
  }

  buildBalls() {
    this.ballMeshes = [];
    this.ballQuat = [];
    const geo = new THREE.SphereGeometry(R, 48, 32);
    for (let i = 0; i < 16; i++) {
      const m = new THREE.Mesh(geo, new THREE.MeshPhysicalMaterial({
        map: ballTexture(i), roughness: 0.08, metalness: 0, clearcoat: 1, clearcoatRoughness: 0.04, envMapIntensity: 1.2 }));
      m.castShadow = true; m.receiveShadow = true; m.visible = false;
      this.scene.add(m); this.ballMeshes.push(m);
    }
  }

  syncBalls(balls, dt) {
    const q = new THREE.Quaternion(), ax = new THREE.Vector3();
    for (const b of balls) {
      const m = this.ballMeshes[b.id];
      if (b.state === 'off') { m.visible = false; continue; }
      if (b.state === 'pocketed') {
        b.sink += dt * 3;
        const p = POCKETS[b.pocket];
        m.visible = b.sink < 1.2;
        const k = Math.min(1, b.sink * 2);
        m.position.set(b.x + (p.x - b.x) * k * 0.7, R - Math.min(b.sink, 1) * 0.09, b.z + (p.z - b.z) * k * 0.7);
        continue;
      }
      m.visible = true; m.position.set(b.x, b.y, b.z);
      const w = Math.hypot(b.wx, b.wy, b.wz);
      if (w > 1e-4 && dt > 0) {
        ax.set(b.wx, b.wy, b.wz).multiplyScalar(1 / w);
        q.setFromAxisAngle(ax, w * dt);
        m.quaternion.premultiply(q);
      }
    }
  }

  buildCue() {
    const cue = new THREE.Group();
    const L = 1.45;
    const part = (len, r0, r1, off, mat) => {
      const g = new THREE.CylinderGeometry(r0, r1, len, 24); g.translate(0, -off - len / 2, 0); g.rotateX(Math.PI / 2);
      const m = new THREE.Mesh(g, mat); m.castShadow = true; cue.add(m);
    };
    part(0.012, 0.0062, 0.0062, 0, new THREE.MeshStandardMaterial({ color: 0x4aa3d6, roughness: 0.9 }));   // đầu cơ phấn lơ
    part(0.02, 0.0063, 0.0066, 0.012, new THREE.MeshStandardMaterial({ color: 0xf4f1ea, roughness: 0.4 })); // phíp
    part(0.75, 0.0068, 0.0105, 0.032, new THREE.MeshStandardMaterial({ color: 0xd9b27c, roughness: 0.35 }));
    part(0.668, 0.0105, 0.0145, 0.782, new THREE.MeshStandardMaterial({ color: 0x2a1608, roughness: 0.3 }));
    this.cue = cue; this.cueLength = L; cue.visible = false; this.scene.add(cue);
    // Cầu tay (bridge): đế + hai ngón
    const br = new THREE.Group();
    const mat = new THREE.MeshStandardMaterial({ color: 0xd8a98a, roughness: 0.6 });
    this.bridgeStem = new THREE.Mesh(new THREE.CylinderGeometry(0.009, 0.013, 1, 12), mat); br.add(this.bridgeStem);
    const fingerGeo = new THREE.CapsuleGeometry(0.007, 0.04, 4, 8);
    this.bridgeFingers = [-1, 1].map((s) => { const f = new THREE.Mesh(fingerGeo, mat); br.add(f); f.userData.s = s; return f; });
    br.visible = false; this.bridge = br; this.scene.add(br);
  }

  // Đặt cơ: cueBall=(x,y,z), angle, elev(độ), (a,b) điểm chạm, pull (khoảng lùi, m)
  poseCue(cueBall, angle, elev, a, b, pull, showBridge) {
    const th = (elev * Math.PI) / 180;
    const d = new THREE.Vector3(Math.cos(angle), 0, Math.sin(angle));
    const right = new THREE.Vector3(-d.z, 0, d.x);
    const up = new THREE.Vector3(0, 1, 0);
    const s = Math.sqrt(Math.max(0, 1 - a * a - b * b));
    const c = d.clone().multiplyScalar(Math.cos(th)).addScaledVector(up, -Math.sin(th));  // trục cơ (từ đuôi tới đầu)
    const contact = new THREE.Vector3(cueBall.x, cueBall.y, cueBall.z)
      .addScaledVector(right, a * R).addScaledVector(up, b * R).addScaledVector(d, -s * R);
    const tip = contact.clone().addScaledVector(c, -(0.004 + pull));
    this.cue.position.copy(tip);
    this.cue.lookAt(tip.clone().add(c));
    this.cue.visible = true;
    this.cueDir = d; this.cueAxis = c;
    // cầu tay: đặt dưới thân cơ cách đầu cơ 0.2 m
    const bp = tip.clone().addScaledVector(c, -0.21);
    this.bridge.visible = !!showBridge && bp.y > 0.012;
    if (this.bridge.visible) {
      const h = Math.max(0.01, bp.y - 0.006);
      this.bridgeStem.scale.set(1, h, 1); this.bridgeStem.position.set(bp.x, h / 2, bp.z);
      for (const f of this.bridgeFingers) {
        f.position.set(bp.x + right.x * f.userData.s * 0.014, bp.y - 0.004, bp.z + right.z * f.userData.s * 0.014);
        f.rotation.set(0, 0, 0); f.lookAt(f.position.clone().add(d)); f.rotateX(Math.PI / 2);
      }
    }
  }
  hideCue() { this.cue.visible = false; this.bridge.visible = false; }

  buildAimHelpers() {
    const mk = (color, dashed) => {
      const g = new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(), new THREE.Vector3()]);
      const m = dashed ? new THREE.LineDashedMaterial({ color, dashSize: 0.03, gapSize: 0.02, transparent: true, opacity: 0.9 })
        : new THREE.LineBasicMaterial({ color, transparent: true, opacity: 0.9 });
      const l = new THREE.Line(g, m); l.visible = false; l.frustumCulled = false; this.scene.add(l); return l;
    };
    this.lineCue = mk(0xffffff, false);
    this.lineTarget = mk(0xf59e0b, false);
    this.lineDefl = mk(0x9bd5ff, true);
    this.ghost = new THREE.Mesh(new THREE.RingGeometry(R * 0.86, R, 40),
      new THREE.MeshBasicMaterial({ color: 0xffffff, side: THREE.DoubleSide, transparent: true, opacity: 0.9 }));
    this.ghost.rotation.x = -Math.PI / 2; this.ghost.visible = false; this.scene.add(this.ghost);
    // vòng đặt bi (xanh hợp lệ / đỏ không hợp lệ)
    this.placeRing = new THREE.Mesh(new THREE.RingGeometry(R * 1.15, R * 1.5, 40),
      new THREE.MeshBasicMaterial({ color: 0x22c55e, side: THREE.DoubleSide, transparent: true, opacity: 0.95 }));
    this.placeRing.rotation.x = -Math.PI / 2; this.placeRing.visible = false; this.scene.add(this.placeRing);
    this.headLine = new THREE.Mesh(new THREE.PlaneGeometry(0.008, HW * 2 - 0.04),
      new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.5 }));
    this.headLine.rotation.x = -Math.PI / 2; this.headLine.position.set(-0.635, 0.003, 0); this.headLine.visible = false; this.scene.add(this.headLine);
  }

  setLine(line, pts) {
    if (!pts) { line.visible = false; return; }
    line.geometry.setFromPoints(pts.map((p) => new THREE.Vector3(p.x, p.y ?? R, p.z)));
    line.computeLineDistances(); line.visible = true;
  }

  // Hiển thị đường ngắm. info: {from, to, ghost, targetDir, deflect}
  showAim(info, full) {
    if (!info) { this.hideAim(); return; }
    this.setLine(this.lineCue, [info.from, info.ghost || info.to]);
    if (info.ghost) {
      this.ghost.position.set(info.ghost.x, 0.004 + R, info.ghost.z);
      this.ghost.rotation.set(-Math.PI / 2, 0, 0);
      this.ghost.position.y = R; this.ghost.visible = true;
      const len = full ? 0.55 : 0.1;
      const t = info.targetDir;
      this.setLine(this.lineTarget, [info.targetPos, { x: info.targetPos.x + t.x * len, z: info.targetPos.z + t.z * len }]);
      const dl = full ? 0.3 : 0.0;
      if (dl && info.deflect) this.setLine(this.lineDefl, [info.ghost, { x: info.ghost.x + info.deflect.x * dl, z: info.ghost.z + info.deflect.z * dl }]);
      else this.lineDefl.visible = false;
    } else { this.ghost.visible = false; this.lineTarget.visible = false; this.lineDefl.visible = false; }
  }
  hideAim() { this.lineCue.visible = this.lineTarget.visible = this.lineDefl.visible = this.ghost.visible = false; }

  // Vạch/vùng mục tiêu của bài tập
  buildMarkers() {
    this.markers = new THREE.Group(); this.scene.add(this.markers);
  }
  setZone(zone) {
    this.markers.clear();
    if (!zone) return;
    const col = zone.type === 'line' && zone.past === 'gt' ? 0xf5c518 : 0x22c55e;
    const mat = new THREE.MeshBasicMaterial({ color: col, transparent: true, opacity: 0.55, side: THREE.DoubleSide });
    let m;
    if (zone.type === 'circle') {
      m = new THREE.Mesh(new THREE.RingGeometry(zone.r - 0.008, zone.r, 64), mat);
      m.position.set(zone.x, 0.003, zone.z);
    } else {
      m = new THREE.Mesh(new THREE.PlaneGeometry(0.012, HW * 2 - 0.1), mat);
      m.position.set(zone.v, 0.003, 0);
    }
    m.rotation.x = -Math.PI / 2; this.markers.add(m);
  }

  render() { this.lamp.visible = this.camera.position.y < 1.4; this.renderer.render(this.scene, this.camera); }
}

// Raycast phân tích: bi cái đi theo hướng d -> bi bị chạm đầu tiên hoặc băng
export function computeAim(balls, angle) {
  const c = balls[0];
  const d = { x: Math.cos(angle), z: Math.sin(angle) };
  let best = Infinity, hit = null;
  for (const o of balls) {
    if (o.id === 0 || o.state !== 'play') continue;
    const fx = o.x - c.x, fz = o.z - c.z;
    const t = fx * d.x + fz * d.z;
    if (t <= 0) continue;
    const perp2 = fx * fx + fz * fz - t * t;
    if (perp2 > 4 * R * R) continue;
    const tt = t - Math.sqrt(4 * R * R - perp2);
    if (tt < best) { best = tt; hit = o; }
  }
  // khoảng cách tới băng
  let wall = Infinity;
  if (d.x > 1e-6) wall = Math.min(wall, (HL - R - c.x) / d.x); else if (d.x < -1e-6) wall = Math.min(wall, (-HL + R - c.x) / d.x);
  if (d.z > 1e-6) wall = Math.min(wall, (HW - R - c.z) / d.z); else if (d.z < -1e-6) wall = Math.min(wall, (-HW + R - c.z) / d.z);
  const from = { x: c.x, z: c.z };
  if (hit && best < wall) {
    const ghost = { x: c.x + d.x * best, z: c.z + d.z * best };
    let nx = hit.x - ghost.x, nz = hit.z - ghost.z; const nl = Math.hypot(nx, nz) || 1; nx /= nl; nz /= nl;
    const dn = d.x * nx + d.z * nz;
    let tx = d.x - dn * nx, tz = d.z - dn * nz; const tl = Math.hypot(tx, tz);
    return { from, ghost, targetPos: { x: hit.x, z: hit.z }, targetDir: { x: nx, z: nz },
      deflect: tl > 1e-3 ? { x: tx / tl, z: tz / tl } : null, hit: hit.id, dist: best };
  }
  return { from, to: { x: c.x + d.x * wall, z: c.z + d.z * wall }, hit: null, dist: wall };
}
