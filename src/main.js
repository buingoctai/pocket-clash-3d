// Vòng lặp game, máy trạng thái, điều khiển chuột/bàn phím.
import * as THREE from 'three';
import { R, HL, HW, FOOT, HEAD_X, MAX_ELEV, groupOf, POCKETS } from './constants.js';
import { World, applyShot, STEP, cloneBalls, restoreBalls } from './physics.js';
import { Scene3D, computeAim } from './scene.js';
import { CameraRig, CAM_MODES } from './camera.js';
import { Sound } from './audio.js';
import { UI } from './ui.js';
import { newMatchState, evaluateShot, applyResult, other } from './rules.js';
import { chooseShot, chooseCuePlacement, validCuePos } from './ai.js';
import { DRILLS, rackBalls, setupDrill, emptyBalls, place } from './training.js';

const canvas = document.getElementById('c');
const sc = new Scene3D(canvas);
const rig = new CameraRig(sc.camera, canvas);
const sound = new Sound();
const ui = new UI();

const G = {
  mode: 'lobby',           // lobby | training | match
  phase: 'lobby',          // lobby | aim | striking | moving | placing | ai | over
  balls: rackBalls(),
  world: null,
  aim: { angle: 0, power: 0, a: 0, b: 0, elev: 0 },
  st: null, opts: { mode: 'ai', level: 'medium' },
  drillIdx: 0, drillDone: false, undo: [],
  showAssist: true, showBridge: true, moveTool: false, grabbed: null,
  strike: null, shotPower: 0, cineDone: false, ballsBefore: null, lastShot: null,
  aiPlan: null, aiTimer: 0, pointer: null, acc: 0, charging: false, powerDrag: false, lastAimDir: { x: 1, z: 0 },
};
window.__game = G;   // phục vụ kiểm thử

function newWorld() {
  G.world = new World(G.balls);
  G.world.onEvent = (ev) => { sound.play(ev); };
}
newWorld();

// ----------------------------------------------------------------- tiện ích
const humanTurn = () => G.mode === 'training' || (G.mode === 'match' && (G.opts.mode === 'pvp' || G.st.current === 0));
const aimDir = () => ({ x: Math.cos(G.aim.angle), z: Math.sin(G.aim.angle) });
const cue = () => G.balls[0];
const overlayOpen = () => !!document.querySelector('.overlay:not(.hidden):not(#lobby)') || (G.mode === 'lobby');

function freeSpot(x, z, id = 0) {
  for (let r = 0; r < 1.2; r += 0.02) for (let a = 0; a < 12; a++) {
    const px = x + Math.cos(a * Math.PI / 6) * r, pz = z + Math.sin(a * Math.PI / 6) * r;
    if (validSpot(id, px, pz)) return { x: px, z: pz };
  }
  return { x, z };
}
function validSpot(id, x, z) {
  if (Math.abs(x) > HL - R || Math.abs(z) > HW - R) return false;
  for (const p of POCKETS) if (Math.hypot(x - p.x, z - p.z) < p.capture + R * 0.5) return false;
  for (const o of G.balls) if (o.id !== id && o.state === 'play' && Math.hypot(o.x - x, o.z - z) < 2 * R + 0.001) return false;
  return true;
}
function putBall(id, x, z) { place(G.balls[id], x, z); }
function pointAtNearest() {
  const t = G.balls.filter((b) => b.id !== 0 && b.state === 'play');
  if (!t.length) return;
  const c = cue(); let best = t[0], bd = 9;
  for (const b of t) { const d = Math.hypot(b.x - c.x, b.z - c.z); if (d < bd) { bd = d; best = b; } }
  G.aim.angle = Math.atan2(best.z - c.z, best.x - c.x);
}
function setHit(a, b) { G.aim.a = a; G.aim.b = b; ui.setHit(a, b, false); }
function setElev(e) { G.aim.elev = Math.max(0, Math.min(MAX_ELEV, e)); ui.setElev(G.aim.elev); }
function setPower(p) { G.aim.power = Math.max(0, Math.min(1, p)); ui.setPower(G.aim.power); }
function resetAim() { setPower(0); G.charging = false; G.powerDrag = false; }

// ----------------------------------------------------------------- chuyển màn hình
function toLobby() {
  G.mode = 'lobby'; G.phase = 'lobby'; G.balls = rackBalls(); newWorld(); G.st = null;
  rig.lobby = true; rig.clearCine(); sc.hideCue(); sc.hideAim(); sc.setZone(null); sc.placeRing.visible = false;
  ui.hide('hud'); ui.hide('result'); ui.show('lobby'); ui.hideBanner();
}

function enterGame(mode) {
  G.mode = mode; rig.lobby = false; ui.hide('lobby'); ui.show('hud'); ui.setMode(mode);
  rig.setMode('pov'); ui.setCamActive('pov');
  setHit(0, 0); setElev(0); resetAim(); G.moveTool = false; ui.setMoveTool(false); G.undo = [];
  rig.clearCine();
}

function startTraining(idx = 0) {
  enterGame('training');
  G.balls = emptyBalls(); newWorld();
  loadDrill(idx);
  ui.banner('Chào mừng đến Phòng Luyện Tập! Kéo chuột để xoay hướng ngắm, kéo thanh Lực để đánh.', '', 4500);
}

function loadDrill(idx) {
  idx = (idx + DRILLS.length) % DRILLS.length;
  G.drillIdx = idx; G.drillDone = false; G.undo = [];
  const d = DRILLS[idx];
  G.balls.forEach((b) => { b.state = 'off'; });
  setupDrill(G.balls, d);
  G.drillCueStart = { x: cue().x, z: cue().z };
  sc.setZone(d.zone || null);
  G.phase = 'aim'; resetAim(); setElev(0); setHit(0, 0);
  pointAtNearest();
  ui.setDrill(d, d.free ? '' : 'Chưa hoàn thành');
  ui.setTray(G.balls, pickFromTray);
}

function startMatch(opts) {
  G.opts = opts; enterGame('match');
  G.balls = rackBalls(); newWorld(); G.st = newMatchState(); sc.setZone(null);
  G.balls[0].state = 'play'; putBall(0, HEAD_X - 0.3, 0);
  G.aim.angle = 0;
  updatePlayers();
  beginTurn(true);
}

function names() {
  const n = ['Người chơi 1', G.opts.mode === 'ai' ? `AI (${{ easy: 'Dễ', medium: 'Trung bình', hard: 'Khó' }[G.opts.level]})` : 'Người chơi 2'];
  n.ai = G.opts.mode === 'ai'; return n;
}
function updatePlayers() { if (G.st) ui.setPlayers(names(), G.st, G.balls, G.st.current); }

// Bắt đầu lượt mới (prefix: thông báo kết quả cú đánh trước)
function beginTurn(first = false, prefix = '', kind = 'good') {
  const st = G.st; updatePlayers(); resetAim();
  const who = names()[st.current];
  const isAI = G.opts.mode === 'ai' && st.current === 1;
  const pre = prefix ? `${prefix} · ` : '';
  if (st.ballInHand) {
    if (cue().state !== 'play') { const sp = freeSpot(st.isBreak ? HEAD_X - 0.3 : 0, 0); putBall(0, sp.x, sp.z); cue().state = 'placing'; }
    G.phase = isAI ? 'ai' : 'placing';
    if (!isAI) ui.banner(pre + (st.isBreak ? `${who}: di chuột chọn vị trí bi cái sau vạch đầu bàn, bấm để xác nhận rồi phá bi`
      : `${who}: di chuột chọn vị trí hợp lệ (vòng xanh), bấm để đặt bi cái`), prefix ? kind : 'good', 0);
  } else G.phase = isAI ? 'ai' : 'aim';
  if (G.phase === 'aim') { pointAtNearest(); if (!first || prefix) ui.banner(pre + `Lượt của ${who}`, prefix ? kind : 'good', prefix ? 5500 : 2200); }
  if (isAI) { startAI(); ui.banner(pre + `${who} đang suy nghĩ…`, prefix ? kind : '', 0); }
}

// ----------------------------------------------------------------- AI
function startAI() {
  G.phase = 'ai'; G.aiTimer = 0; G.aiPlan = null; G.aiStage = 'think';
}
function updateAI(dt) {
  G.aiTimer += dt;
  if (G.aiStage === 'think' && G.aiTimer > 0.9) {
    const st = G.st;
    if (st.ballInHand) {
      const p = chooseCuePlacement(G.balls, st);
      cue().state = 'play'; putBall(0, p.x, p.z); st.ballInHand = false;
    }
    G.aiPlan = chooseShot(G.balls, st, G.opts.level);
    G.aiStage = 'aim'; G.aiTimer = 0; G.aiFrom = G.aim.angle;
    let diff = G.aiPlan.angle - G.aiFrom; diff = Math.atan2(Math.sin(diff), Math.cos(diff)); G.aiDiff = diff;
    setHit(G.aiPlan.a, G.aiPlan.b); setElev(G.aiPlan.elev || 0);
  } else if (G.aiStage === 'aim') {
    const k = Math.min(1, G.aiTimer / 0.9); const e = k * k * (3 - 2 * k);
    G.aim.angle = G.aiFrom + G.aiDiff * e;
    if (G.aiTimer > 0.9) { G.aiStage = 'power'; G.aiTimer = 0; }
  } else if (G.aiStage === 'power') {
    setPower(Math.min(G.aiPlan.power, G.aiTimer / 0.8 * G.aiPlan.power));
    if (G.aiTimer > 0.8) { G.aiStage = 'fire'; fire(); }
  }
}

// ----------------------------------------------------------------- đánh bi
function fire() {
  if (G.aim.power < 0.01) return;
  G.shotPower = G.aim.power;
  G.strike = { t: 0, pull: 0.012 + G.aim.power * 0.28 };
  G.phase = 'striking'; G.charging = false; ui.hideBanner();
}

function releaseShot() {
  const s = { angle: G.aim.angle, power: G.aim.power, a: G.aim.a, b: G.aim.b, elev: G.aim.elev };
  G.lastShot = s;
  if (G.mode === 'training') {
    G.undo.push({ balls: cloneBalls(G.balls), done: G.drillDone });
    if (G.undo.length > 30) G.undo.shift();
  }
  G.ballsBefore = cloneBalls(G.balls);
  G.world.resetLog(); G.cineDone = false; G.acc = 0;
  applyShot(G.world, s);
  G.phase = 'moving'; sc.hideCue(); sc.hideAim(); setPower(0);
}

function finishShot() {
  G.phase = 'aim'; rig.clearCine();
  sound.play({ type: 'ui' });
  if (G.mode === 'training') finishTrainingShot(); else finishMatchShot();
}

function finishTrainingShot() {
  const d = DRILLS[G.drillIdx];
  const res = d.check({ log: G.world.log, balls: G.balls, shot: G.lastShot });
  if (res.done) { G.drillDone = true; ui.setDrillStatus(res.msg, true); ui.banner(res.msg + ' Bấm "Bài sau" để tiếp tục.', 'good', 5000); sound.play({ type: 'win' }); }
  else if (!d.free) { ui.setDrillStatus(res.msg, false); }
  if (cue().state !== 'play') { const s = freeSpot(G.drillCueStart.x, G.drillCueStart.z); putBall(0, s.x, s.z); if (d.free) ui.banner('Bi cái rơi lỗ – đã đặt lại bi cái.', 'foul', 3000); }
  ui.setTray(G.balls, pickFromTray);
  resetAim(); pointAtNearest();
}

function finishMatchShot() {
  const st = G.st;
  const res = evaluateShot(G.world.log, st, G.ballsBefore);
  const who = names()[st.current];
  const msgs = [];
  if (res.foul) msgs.push(`PHẠM QUY: ${res.reasons.join('; ')}`);
  msgs.push(...res.messages);
  if (res.respot8) { const s = freeSpot(FOOT.x, 0, 8); putBall(8, s.x, s.z); msgs.push('Bi số 8 xuống lỗ trong cú phá – đặt lại lên chấm cuối bàn'); }
  applyResult(st, res);
  if (cue().state === 'pocketed') cue().state = 'off';
  updatePlayers();
  if (st.winner !== null) {
    G.phase = 'over'; sound.play({ type: 'win' });
    showMatchResult(); return;
  }
  if (res.foul) sound.play({ type: 'foul' });
  if (res.foul) msgs.push(`${names()[other(st.current)]} phạm quy → ${names()[st.current]} được đặt bi cái tự do`);
  else if (res.switchTurn) msgs.push(`Hết lượt ${who}`);
  else msgs.push(`${who} tiếp tục đánh`);
  beginTurn(true, msgs.join(' · '), res.foul ? 'foul' : 'good');
}

function showMatchResult() {
  const st = G.st, w = st.winner;
  const count = (p) => { const g = st.groups[p]; return g ? G.balls.filter((b) => b.id && groupOf(b.id) === g && b.state !== 'play').length : 0; };
  ui.showResult(`🏆 ${names()[w]} chiến thắng!`, st.winReason,
    [{ label: `${names()[0]} – bi đã ăn`, value: count(0) }, { label: `${names()[1]} – bi đã ăn`, value: count(1) }]);
  ui.hideBanner();
}

// ----------------------------------------------------------------- khay bi & công cụ đặt lại
function pickFromTray(id) {
  const s = freeSpot(FOOT.x, 0, id); putBall(id, s.x, s.z); ui.setTray(G.balls, pickFromTray);
}

// ----------------------------------------------------------------- nhập liệu
const ray = new THREE.Raycaster(), ndc = new THREE.Vector2(), plane = new THREE.Plane(new THREE.Vector3(0, 1, 0), -R);
function ground(e) {
  const r = canvas.getBoundingClientRect();
  ndc.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
  ray.setFromCamera(ndc, sc.camera); const p = new THREE.Vector3();
  return ray.ray.intersectPlane(plane, p) ? p : null;
}
let dragAim = null;
canvas.addEventListener('pointerdown', (e) => {
  sound.init();
  if (e.button !== 0 || G.mode === 'lobby') return;
  const g = ground(e);
  if (G.mode === 'training' && G.moveTool && g) {
    let best = null, bd = R * 1.6;
    for (const b of G.balls) if (b.state === 'play') { const d = Math.hypot(b.x - g.x, b.z - g.z); if (d < bd) { bd = d; best = b; } }
    if (best) { G.grabbed = best.id; canvas.setPointerCapture(e.pointerId); }
    return;
  }
  if (G.phase === 'placing' && g) { G.pointer = e; updatePlacing(); tryPlace(); return; }
  if (G.phase === 'aim' && humanTurn()) { dragAim = { x: e.clientX }; canvas.setPointerCapture(e.pointerId); }
});
canvas.addEventListener('pointermove', (e) => {
  G.pointer = e;
  if (G.grabbed !== null) {
    const g = ground(e); if (g && validSpot(G.grabbed, g.x, g.z)) { G.balls[G.grabbed].x = g.x; G.balls[G.grabbed].z = g.z; }
    return;
  }
  if (dragAim) {
    const dx = e.clientX - dragAim.x; dragAim.x = e.clientX;
    G.aim.angle += dx * 0.0035 * (e.shiftKey ? 0.12 : 1);
  }
});
canvas.addEventListener('pointerup', () => { dragAim = null; G.grabbed = null; });
function tryPlace() {
  const st = G.st; const x = cue().x, z = cue().z;
  if (!validCuePos(G.balls, x, z, st.isBreak)) { ui.banner('Vị trí không hợp lệ (trùng bi hoặc ngoài vùng cho phép)', 'foul', 1800); return; }
  cue().state = 'play'; putBall(0, x, z); st.ballInHand = false; G.phase = 'aim'; pointAtNearest(); ui.hideBanner();
  sound.play({ type: 'ui' });
}

const keys = new Set();
window.addEventListener('keydown', (e) => {
  sound.init();
  if (overlayOpen()) return;
  if (e.target && (e.target.tagName === 'SELECT')) { if (e.key.length === 1 || e.key === ' ') e.target.blur(); }
  const k = e.key.toLowerCase();
  if (e.ctrlKey && k === 'z') { e.preventDefault(); undoShot(); return; }
  if (k === ' ') { e.preventDefault(); if (!e.repeat && G.phase === 'aim' && humanTurn()) { G.charging = true; G.powerDrag = false; } return; }
  if (k === 'escape') { if (G.phase === 'aim') resetAim(); return; }
  if (k === 'c' && !e.repeat) { rig.cycle(); return; }
  if (['1', '2', '3', '4'].includes(k)) { rig.setMode(CAM_MODES[+k - 1]); return; }
  if (k === 'r') { setHit(0, 0); return; }
  keys.add(k);
});
window.addEventListener('keyup', (e) => {
  const k = e.key.toLowerCase(); keys.delete(k);
  if (k === ' ' && G.charging) { G.charging = false; if (G.phase === 'aim' && G.aim.power >= 0.01) fire(); }
});
window.addEventListener('blur', () => keys.clear());

function undoShot() {
  if (G.mode !== 'training' || G.phase === 'moving' || G.phase === 'striking' || !G.undo.length) return;
  const s = G.undo.pop(); restoreBalls(G.balls, s.balls); G.drillDone = s.done;
  G.phase = 'aim'; resetAim(); ui.setDrillStatus(G.drillDone ? 'Đã hoàn thành' : 'Đã hoàn tác cú đánh gần nhất', G.drillDone ? true : undefined);
  ui.setTray(G.balls, pickFromTray); sound.play({ type: 'ui' });
}

// ----------------------------------------------------------------- liên kết UI
ui.on('ui', () => sound.init());
ui.on('startTraining', () => { sound.init(); startTraining(0); });
ui.on('startMatch', (o) => { sound.init(); startMatch(o); });
ui.on('rematch', () => startMatch(G.opts));
ui.on('toLobby', () => toLobby());
ui.on('toggleSound', () => { sound.init(); sound.setMuted(!sound.muted); ui.setSound(!sound.muted); });
ui.on('hit', (a, b) => { G.aim.a = a; G.aim.b = b; });
ui.on('elev', (e) => setElev(e));
ui.on('cam', (m) => rig.setMode(m));
ui.on('toggleAction', () => { rig.actionEnabled = !rig.actionEnabled; ui.setToggle('btnAction', rig.actionEnabled); });
ui.on('toggleAim', () => { G.showAssist = !G.showAssist; ui.setToggle('btnAimAssist', G.showAssist, 'Đường ngắm'); });
ui.on('toggleBridge', () => { G.showBridge = !G.showBridge; ui.setToggle('btnBridge', G.showBridge, 'Cầu tay'); });
ui.on('undo', undoShot);
ui.on('resetDrill', () => { if (G.phase === 'moving' || G.phase === 'striking') return; const u = G.undo; G.undo = []; loadDrill(G.drillIdx); G.undo = u.length ? u : []; });
ui.on('toggleMove', () => { G.moveTool = !G.moveTool; ui.setMoveTool(G.moveTool); ui.banner(G.moveTool ? 'Chế độ đặt lại bi: kéo bất kỳ viên bi nào để đổi vị trí' : 'Đã tắt chế độ đặt lại bi', '', 2500); });
ui.on('drillStep', (d) => { if (G.phase !== 'moving') loadDrill(G.drillIdx + d); });
ui.on('drillPick', (id) => { const i = DRILLS.findIndex((x) => x.id === id); if (i >= 0 && G.phase !== 'moving') loadDrill(i); });
ui.on('powerStart', () => { if (G.phase === 'aim' && humanTurn()) G.powerDrag = true; });
ui.on('power', (p) => { if (G.powerDrag && G.phase === 'aim') setPower(p); });
ui.on('powerRelease', () => { if (!G.powerDrag) return; G.powerDrag = false; if (G.phase === 'aim' && G.aim.power >= 0.01) fire(); else resetAim(); });
ui.on('powerCancel', () => { G.powerDrag = false; resetAim(); });
rig.onMode = (m) => ui.setCamActive(m);

// ----------------------------------------------------------------- vòng lặp
function cinematicCheck() {
  if (G.cineDone || !rig.actionEnabled) return;
  for (const b of G.balls) {
    if (b.state !== 'play' || b.id === 0) continue;
    const sp = Math.hypot(b.vx, b.vz); if (sp < 1.0) continue;
    if (!(b.id === 8 || G.shotPower > 0.6)) continue;
    for (let i = 0; i < POCKETS.length; i++) {
      const p = POCKETS[i], dx = p.x - b.x, dz = p.z - b.z, dl = Math.hypot(dx, dz);
      if (dl < 0.4 && dl > 0.06 && (dx * b.vx + dz * b.vz) / (dl * sp) > 0.85) { rig.cinematic(b, i, 1.6); G.cineDone = true; return; }
    }
  }
}

let last = performance.now();
function frame(now) {
  const dt = Math.min(0.05, (now - last) / 1000); last = now;
  update(dt);
  render(dt);
  requestAnimationFrame(frame);
}

function update(dt) {
  if (G.mode === 'lobby') { G.phase = 'lobby'; return; }
  const aimable = G.phase === 'aim' && humanTurn();
  if (aimable) {
    const sh = keys.has('shift') ? 0.12 : 1;
    if (keys.has('a') || keys.has('arrowleft')) G.aim.angle -= 1.3 * dt * sh;
    if (keys.has('d') || keys.has('arrowright')) G.aim.angle += 1.3 * dt * sh;
    if (keys.has('w')) { setElev(G.aim.elev + 30 * dt); }
    if (keys.has('s')) { setElev(G.aim.elev - 30 * dt); }
    if (G.charging) setPower(Math.min(1, G.aim.power + dt * 0.55));
  }
  if (G.phase === 'ai') updateAI(dt);
  if (G.phase === 'striking') {
    G.strike.t += dt;
    if (G.strike.t >= 0.09) { G.strike = null; releaseShot(); }
  }
  if (G.phase === 'moving') {
    G.acc += dt; let n = 0;
    while (G.acc >= STEP && n < 100) { G.world.step(STEP); G.acc -= STEP; n++; }
    cinematicCheck();
    if (!G.world.isMoving() && n < 100) { G.acc = 0; finishShot(); }
  }
  if (G.phase === 'placing') updatePlacing();
  if (G.mode === 'match' && G.phase === 'aim') updatePlayers_throttled();
}
function updatePlacing() {
  const g = G.pointer && ground(G.pointer);
  if (g) {
    const c = cue(); c.state = 'placing';
    const lim = G.st.isBreak ? HEAD_X : HL - R;
    c.x = Math.max(-HL + R, Math.min(lim, g.x)); c.z = Math.max(-HW + R, Math.min(HW - R, g.z));
  }
  sc.placeRing.userData.ok = validCuePos(G.balls, cue().x, cue().z, G.st.isBreak);
}
let upT = 0; function updatePlayers_throttled() { if (performance.now() - upT > 400) { upT = performance.now(); updatePlayers(); } }

function render(dt) {
  const c = cue();
  const d = aimDir(); if (G.phase === 'aim' || G.phase === 'ai' || G.phase === 'striking' || G.phase === 'placing') G.lastAimDir = d;
  // bi cái đang đặt: vẫn hiển thị
  const drawBalls = G.balls;
  const savedState = c.state;
  if (c.state === 'placing') c.state = 'play';
  sc.syncBalls(drawBalls, G.mode === 'lobby' ? 0 : dt);
  c.state = savedState;
  // Cơ + đường ngắm
  const cueVisible = G.mode !== 'lobby' && (G.phase === 'aim' || G.phase === 'striking' || G.phase === 'ai') && c.state === 'play';
  if (cueVisible) {
    let pull = 0.012 + G.aim.power * 0.28;
    if (G.phase === 'striking') pull = G.strike.pull * (1 - Math.min(1, G.strike.t / 0.09) ** 2);
    sc.poseCue({ x: c.x, y: c.y, z: c.z }, G.aim.angle, G.aim.elev, G.aim.a, G.aim.b, pull, G.showBridge);
    if (G.showAssist && G.phase !== 'striking' && !(G.phase === 'ai' && G.aiStage === 'think')) sc.showAim(computeAim(G.balls, G.aim.angle), G.mode === 'training');
    else sc.hideAim();
  } else { sc.hideCue(); if (G.phase !== 'moving') sc.hideAim(); }
  // vòng đặt bi
  const showRing = (G.phase === 'placing' && G.mode !== 'lobby');
  sc.placeRing.visible = showRing; sc.headLine.visible = showRing && G.st && G.st.isBreak;
  if (showRing) { sc.placeRing.position.set(c.x, 0.004, c.z); sc.placeRing.material.color.set(sc.placeRing.userData.ok ? 0x22c55e : 0xef4444); }
  else if (G.grabbed !== null) { /* kéo bi */ }
  // camera
  rig.update(dt, camCtx());
  sc.render();
}
function camCtx() {
  const c = cue();
  const last = (c.state === 'play' || c.state === 'placing') ? c : { x: 0, y: R, z: 0 };
  return { cueBall: last, aimDir: G.lastAimDir, moving: G.phase === 'moving', elev: G.aim.elev };
}
G.fire = fire; G.tick = (sec) => { for (let t = 0; t < sec; t += 0.05) update(0.05); };
G.rig = rig; G.settleCamera = () => { for (let i = 0; i < 120; i++) rig.update(0.05, camCtx()); };

ui.setSound(true); ui.setElev(0); ui.setHit(0, 0, false); ui.setPower(0);
toLobby();
rig.setMode('pov');
requestAnimationFrame(frame);
