// Vòng lặp game, máy trạng thái, điều khiển chuột/bàn phím, chế độ 2P Offline và đồng bộ Online MQTT 5.0.
import * as THREE from 'three';
import { R, HL, HW, FOOT, HEAD_X, MAX_ELEV, groupOf, GROUP_NAME, POCKETS } from './constants.js';
import { World, applyShot, STEP, cloneBalls, restoreBalls } from './physics.js';
import { Scene3D, computeAim } from './scene.js';
import { CameraRig, CAM_MODES } from './camera.js';
import { Sound } from './audio.js';
import { UI } from './ui.js';
import { newMatchState, evaluateShot, applyResult, other } from './rules.js';
import { chooseShot, chooseCuePlacement, validCuePos } from './ai.js';
import { DRILLS, rackBalls, setupDrill, emptyBalls, place } from './training.js';
import { DEFAULT_LOCAL_NAMES, normalizePlayerName, nextLocalStarter } from './local.js';
import {
  RoomNet,
  isValidRoomCode,
  normalizeRoomCode,
  formatRoomCode,
  normalizeRoomRules,
  serializeBalls,
  deserializeBalls,
  serializeState,
  deserializeState,
} from './net.js';

const canvas = document.getElementById('c');
const sc = new Scene3D(canvas);
const rig = new CameraRig(sc.camera, canvas);
const sound = new Sound();
const ui = new UI();
const net = new RoomNet();

const G = {
  mode: 'lobby',           // lobby | training | match
  phase: 'lobby',          // lobby | aim | striking | moving | placing | ai | reconciling | over
  balls: rackBalls(),
  world: null,
  aim: { angle: 0, power: 0, a: 0, b: 0, elev: 0 },
  st: null, opts: { mode: 'ai', level: 'medium' },
  online: null,
  drillIdx: 0, drillDone: false, undo: [],
  aimAssistPref: true,
  showAssist: true, showBridge: true, moveTool: false, grabbed: null,
  strike: null, shotPower: 0, cineDone: false, ballsBefore: null, lastShot: null,
  aiPlan: null, aiTimer: 0, pointer: null, acc: 0, charging: false, powerDrag: false, lastAimDir: { x: 1, z: 0 },
};
window.__game = G;   // phục vụ kiểm thử
G.net = net;

net.setSnapshotProvider(() => ({
  balls: serializeBalls(G.balls),
  st: serializeState(G.st),
}));

function newWorld() {
  G.world = new World(G.balls);
  G.world.onEvent = (ev) => { sound.play(ev); };
}
newWorld();

// ----------------------------------------------------------------- tiện ích
const humanTurn = () => {
  if (G.mode === 'training') return true;
  if (G.mode !== 'match' || !G.st) return false;
  if (G.opts.mode === 'local') return true;
  if (G.opts.mode === 'online') {
    return Boolean(G.st && G.online && G.st.current === G.online.role && G.online.connected && G.online.opponentOnline);
  }
  return G.st.current === 0;
};
G.humanTurn = humanTurn;

function isAimAssistAllowed() {
  return !(G.mode === 'match' && G.opts.mode === 'online' && G.online?.rules?.allowAimAssist === false);
}

function syncAimAssistUi() {
  const allowed = isAimAssistAllowed();
  G.showAssist = allowed ? G.aimAssistPref : false;
  ui.setAimAssistState({ allowed, on: G.showAssist });
}

const aimDir = () => ({ x: Math.cos(G.aim.angle), z: Math.sin(G.aim.angle) });
const cue = () => G.balls[0];
const overlayOpen = () => !!document.querySelector('.overlay:not(.hidden):not(#lobby)') || (G.mode === 'lobby');
const isTextInput = (el) => Boolean(el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.isContentEditable));

function syncLock() {
  if (G.mode === 'training') { ui.setControlsLocked(false); return; }
  if (G.mode !== 'match') { ui.setControlsLocked(true); return; }
  const active = (G.phase === 'aim' || G.phase === 'placing') && humanTurn();
  ui.setControlsLocked(!active);
  if (!active) { G.charging = false; G.powerDrag = false; }
}

function updateOnlineHud() {
  if (G.mode === 'match' && G.opts.mode === 'online' && G.online) {
    const count = (G.online.connected ? 1 : 0) + (G.online.opponentOnline ? 1 : 0);
    ui.setOnlineBadge({
      visible: true,
      room: G.online.room,
      count: Math.max(1, count),
      connected: G.online.connected,
      opponentOnline: G.online.opponentOnline,
    });
  } else {
    ui.setOnlineBadge({ visible: false });
  }
}

function clearRoomUrlParam() {
  try {
    const u = new URL(window.location.href);
    if (u.searchParams.has('room')) {
      u.searchParams.delete('room');
      window.history.replaceState(null, '', u.toString());
    }
  } catch { /* bỏ qua */ }
}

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

// ----------------------------------------------------------------- đồng bộ Online (~60ms)
let aimSyncTimer = 0, lastAimSyncAt = 0;
let placeSyncTimer = 0, lastPlaceSyncAt = 0;
let lastPlaceSent = { x: NaN, z: NaN };

function clearSyncTimers() {
  clearTimeout(aimSyncTimer); aimSyncTimer = 0;
  clearTimeout(placeSyncTimer); placeSyncTimer = 0;
}

function scheduleAimSync(immediate = false) {
  if (G.mode !== 'match' || G.opts.mode !== 'online' || !G.online || !humanTurn() || G.phase !== 'aim') return;
  const send = () => {
    lastAimSyncAt = performance.now();
    net.sendAim({ angle: G.aim.angle, power: G.aim.power, a: G.aim.a, b: G.aim.b, elev: G.aim.elev });
  };
  const now = performance.now();
  if (immediate || now - lastAimSyncAt >= 60) {
    clearTimeout(aimSyncTimer); aimSyncTimer = 0;
    send();
  } else if (!aimSyncTimer) {
    aimSyncTimer = setTimeout(() => { aimSyncTimer = 0; send(); }, Math.max(0, 60 - (now - lastAimSyncAt)));
  }
}

function schedulePlaceSync() {
  if (G.mode !== 'match' || G.opts.mode !== 'online' || !G.online || !humanTurn() || G.phase !== 'placing') return;
  const c = cue();
  if (Math.abs(c.x - lastPlaceSent.x) < 1e-4 && Math.abs(c.z - lastPlaceSent.z) < 1e-4) return;
  const send = () => {
    lastPlaceSyncAt = performance.now();
    lastPlaceSent = { x: cue().x, z: cue().z };
    net.sendPlacePreview({ x: cue().x, z: cue().z });
  };
  const now = performance.now();
  if (now - lastPlaceSyncAt >= 60) {
    clearTimeout(placeSyncTimer); placeSyncTimer = 0;
    send();
  } else if (!placeSyncTimer) {
    placeSyncTimer = setTimeout(() => { placeSyncTimer = 0; send(); }, Math.max(0, 60 - (now - lastPlaceSyncAt)));
  }
}

// ----------------------------------------------------------------- chuyển màn hình
function toLobby(leaveOnline = true, clearUrl = true) {
  clearSyncTimers();
  if (leaveOnline && net.room) net.leaveRoom();
  G.online = null;
  G.mode = 'lobby'; G.phase = 'lobby'; G.balls = rackBalls(); newWorld(); G.st = null;
  rig.lobby = true; rig.clearCine(); sc.hideCue(); sc.hideAim(); sc.setZone(null); sc.placeRing.visible = false;
  ui.resetOnlineChat(); ui.setOnlineChatVisible(false);
  ui.setLocalBadgeVisible(false);
  ui.hide('hud'); ui.hide('result'); ui.hide('matchSetup'); ui.show('lobby'); ui.hideBanner();
  ui.setOnlineBadge({ visible: false }); ui.setControlsLocked(false); ui.resetOnlineSetup();
  syncAimAssistUi();
  if (clearUrl) clearRoomUrlParam();
}

function enterGame(mode) {
  G.mode = mode; rig.lobby = false; ui.hide('lobby'); ui.hide('result'); ui.show('hud'); ui.setMode(mode);
  rig.setMode('pov'); ui.setCamActive('pov');
  setHit(0, 0); setElev(0); resetAim(); G.moveTool = false; ui.setMoveTool(false); G.undo = [];
  rig.clearCine();
  ui.setOnlineChatVisible(mode === 'match' && G.opts.mode === 'online');
  ui.setLocalBadgeVisible(mode === 'match' && G.opts.mode === 'local');
  updateOnlineHud();
  syncAimAssistUi();
  syncLock();
}

function startTraining(idx = 0) {
  G.opts = { mode: 'ai', level: 'medium' };
  G.online = null;
  ui.resetOnlineChat();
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
  syncLock();
}

function startMatch(opts, bannerPrefix = '') {
  if (opts?.mode === 'local') {
    const rawNames = Array.isArray(opts.names) ? opts.names : DEFAULT_LOCAL_NAMES;
    const n1 = normalizePlayerName(rawNames[0], DEFAULT_LOCAL_NAMES[0]);
    const n2 = normalizePlayerName(rawNames[1], DEFAULT_LOCAL_NAMES[1]);
    const starter = opts.starter === 1 ? 1 : 0;
    G.opts = { mode: 'local', names: [n1, n2], starter };
    G.online = null;
    ui.resetOnlineChat();
    enterGame('match');
    G.balls = rackBalls(); newWorld(); G.st = newMatchState();
    G.st.current = starter;
    sc.setZone(null);
    G.balls[0].state = 'play'; putBall(0, HEAD_X - 0.3, 0);
    G.aim.angle = 0;
    updatePlayers();
    beginTurn(true, bannerPrefix, 'good', { switched: false });
    return;
  }
  G.opts = { mode: 'ai', level: opts?.level || 'medium' };
  G.online = null;
  ui.resetOnlineChat();
  enterGame('match');
  G.balls = rackBalls(); newWorld(); G.st = newMatchState(); sc.setZone(null);
  G.balls[0].state = 'play'; putBall(0, HEAD_X - 0.3, 0);
  G.aim.angle = 0;
  updatePlayers();
  beginTurn(true);
}

function names() {
  if (G.opts.mode === 'local') {
    const pair = Array.isArray(G.opts.names) && G.opts.names.length >= 2
      ? [G.opts.names[0], G.opts.names[1]]
      : [...DEFAULT_LOCAL_NAMES];
    pair.ai = false;
    pair.local = true;
    return pair;
  }
  if (G.opts.mode === 'online' && G.online) {
    const n = G.online.role === 0
      ? ['Bạn (Chủ phòng)', 'Đối thủ (Khách)']
      : ['Đối thủ (Chủ phòng)', 'Bạn (Khách)'];
    n.ai = false;
    n.local = false;
    return n;
  }
  const lvl = { easy: 'Dễ', medium: 'Trung bình', hard: 'Khó' }[G.opts.level] || 'Trung bình';
  const n = ['Người chơi 1', `AI (${lvl})`];
  n.ai = true;
  n.local = false;
  return n;
}
function updatePlayers() { if (G.st) ui.setPlayers(names(), G.st, G.balls, G.st.current); }

// Bắt đầu lượt mới (prefix: thông báo kết quả cú đánh trước)
function beginTurn(first = false, prefix = '', kind = 'good', opts = {}) {
  const st = G.st; updatePlayers(); resetAim();
  const who = names()[st.current];
  const isAI = G.opts.mode === 'ai' && st.current === 1;
  const isLocal = G.opts.mode === 'local';
  const isOnline = G.opts.mode === 'online';
  const isMyTurn = !isOnline || (G.online && st.current === G.online.role);
  const switched = Boolean(opts?.switched);
  const pre = prefix ? `${prefix} · ` : '';

  if (isLocal && switched) {
    setHit(0, 0);
    setElev(0);
  }

  const pAccent = st.current === 0 ? 'p0' : 'p1';

  if (st.ballInHand) {
    if (cue().state !== 'play') { const sp = freeSpot(st.isBreak ? HEAD_X - 0.3 : 0, 0); putBall(0, sp.x, sp.z); cue().state = 'placing'; }
    G.phase = isAI ? 'ai' : 'placing';
    if (isLocal) {
      if (st.isBreak) {
        ui.banner(pre + `${who}: di chuột chọn vị trí bi cái sau vạch đầu bàn, bấm để xác nhận rồi phá bi`, pAccent, 0);
      } else {
        ui.banner(pre + `${who}: di chuột chọn vị trí hợp lệ (vòng xanh), bấm để đặt bi cái`, prefix ? kind : pAccent, 0);
      }
    } else if (!isAI && isMyTurn) {
      ui.banner(pre + (st.isBreak ? `${who}: di chuột chọn vị trí bi cái sau vạch đầu bàn, bấm để xác nhận rồi phá bi`
        : `${who}: di chuột chọn vị trí hợp lệ (vòng xanh), bấm để đặt bi cái`), prefix ? kind : 'good', 0);
    } else if (isOnline && !isMyTurn) {
      ui.banner(pre + 'Đối thủ đang đặt bi cái…', prefix ? kind : '', 0);
    }
  } else {
    G.phase = isAI ? 'ai' : 'aim';
  }
  if (G.phase === 'aim') {
    pointAtNearest();
    if (isLocal) {
      const bKind = (prefix && kind === 'foul') ? 'foul' : pAccent;
      if (switched) {
        ui.banner(pre + `🔄 Đổi lượt → Lượt của ${who}`, bKind, prefix ? 5500 : 4500);
      } else {
        ui.banner(pre + `Lượt của ${who}`, bKind, 3500);
      }
    } else if (isOnline && !isMyTurn) {
      ui.banner(pre + `Lượt của ${who}`, prefix ? kind : '', 0);
    } else if (!first || prefix) {
      ui.banner(pre + `Lượt của ${who}`, prefix ? kind : 'good', prefix ? 5500 : 2200);
    } else if (isOnline && isMyTurn) {
      ui.banner(`Lượt của ${who}`, 'good', 2500);
    }
  }
  if (isAI) { startAI(); ui.banner(pre + `${who} đang suy nghĩ…`, prefix ? kind : '', 0); }
  syncLock();
  if (isOnline && isMyTurn && G.phase === 'aim') scheduleAimSync(true);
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
  clearSyncTimers();
  if (G.opts.mode === 'online' && G.online && humanTurn()) {
    G.online.shotSeq += 1;
    G.online.activeSeq = G.online.shotSeq;
    G.online.pendingShotResult = null;
    G.online.waitingShotResult = false;
    net.sendShot({
      seq: G.online.shotSeq,
      shot: { angle: G.aim.angle, power: G.aim.power, a: G.aim.a, b: G.aim.b, elev: G.aim.elev },
      cuePos: { x: cue().x, z: cue().z },
    });
  }
  G.shotPower = G.aim.power;
  G.strike = { t: 0, pull: 0.012 + G.aim.power * 0.28 };
  G.phase = 'striking'; G.charging = false; ui.hideBanner();
  syncLock();
}

function handleRemoteShot(msg) {
  if (G.mode !== 'match' || G.opts.mode !== 'online' || !G.online) return;
  if (G.st && G.st.current === G.online.role) return;
  clearSyncTimers();
  if (msg.cuePos) {
    cue().state = 'play';
    putBall(0, msg.cuePos.x, msg.cuePos.z);
  }
  if (G.st) G.st.ballInHand = false;
  const s = msg.shot;
  G.aim.angle = s.angle;
  setHit(s.a, s.b);
  setElev(s.elev);
  setPower(s.power);
  G.online.shotSeq = Math.max(G.online.shotSeq, msg.seq || 0);
  G.online.activeSeq = msg.seq;
  G.online.pendingShotResult = null;
  G.online.waitingShotResult = false;
  G.shotPower = s.power;
  G.strike = { t: 0, pull: 0.012 + s.power * 0.28 };
  G.phase = 'striking';
  G.charging = false;
  ui.hideBanner();
  syncLock();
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
  syncLock();
}

function finishShot() {
  rig.clearCine();
  sound.play({ type: 'ui' });
  if (G.mode === 'training') {
    G.phase = 'aim';
    finishTrainingShot();
  } else {
    finishMatchShot();
  }
}

function finishTrainingShot() {
  const d = DRILLS[G.drillIdx];
  const res = d.check({ log: G.world.log, balls: G.balls, shot: G.lastShot });
  if (res.done) { G.drillDone = true; ui.setDrillStatus(res.msg, true); ui.banner(res.msg + ' Bấm "Bài sau" để tiếp tục.', 'good', 5000); sound.play({ type: 'win' }); }
  else if (!d.free) { ui.setDrillStatus(res.msg, false); }
  if (cue().state !== 'play') { const s = freeSpot(G.drillCueStart.x, G.drillCueStart.z); putBall(0, s.x, s.z); if (d.free) ui.banner('Bi cái rơi lỗ – đã đặt lại bi cái.', 'foul', 3000); }
  ui.setTray(G.balls, pickFromTray);
  resetAim(); pointAtNearest();
  syncLock();
}

function finishMatchShot() {
  if (G.opts.mode === 'online' && G.online) {
    const wasShooter = G.st && G.st.current === G.online.role;
    if (!wasShooter) {
      if (G.online.pendingShotResult && G.online.pendingShotResult.seq >= G.online.activeSeq) {
        applyAuthoritativeShotResult(G.online.pendingShotResult);
      } else {
        G.online.waitingShotResult = true;
        G.phase = 'reconciling';
        syncLock();
      }
      return;
    }
  }

  const st = G.st;
  const prevPlayer = st.current;
  const res = evaluateShot(G.world.log, st, G.ballsBefore);
  if (res.respot8) { const s = freeSpot(FOOT.x, 0, 8); putBall(8, s.x, s.z); }
  applyResult(st, res);
  if (cue().state === 'pocketed') cue().state = 'off';

  if (G.opts.mode === 'online' && G.online) {
    net.sendShotResult({
      seq: G.online.shotSeq,
      balls: serializeBalls(G.balls),
      st: serializeState(G.st),
      res,
      prevPlayer,
    });
  }
  presentMatchShotOutcome(res, prevPlayer);
}

function applyAuthoritativeShotResult(msg) {
  if (!G.online || !msg) return;
  G.online.pendingShotResult = null;
  G.online.waitingShotResult = false;
  G.online.resultArrivedAt = 0;
  const nextBalls = deserializeBalls(msg.balls);
  const nextSt = deserializeState(msg.st);
  if (nextBalls) {
    for (let i = 0; i < 16; i++) {
      if (nextBalls[i].state === 'pocketed' && G.balls[i].state === 'pocketed') {
        nextBalls[i].sink = G.balls[i].sink;
      } else if (nextBalls[i].state === 'pocketed') {
        nextBalls[i].sink = 1.2;
      }
    }
    restoreBalls(G.balls, nextBalls);
  }
  if (nextSt) G.st = nextSt;
  G.acc = 0;
  rig.clearCine();
  presentMatchShotOutcome(msg.res || { foul: false, reasons: [], messages: [], switchTurn: false }, msg.prevPlayer);
}

function presentMatchShotOutcome(res, prevPlayer = null) {
  const st = G.st;
  const shooterIdx = prevPlayer !== null && prevPlayer !== undefined ? prevPlayer : st.current;
  const who = names()[shooterIdx];
  const msgs = [];
  if (res.foul) msgs.push(`PHẠM QUY: ${res.reasons.join('; ')}`);
  if (res.assign) {
    msgs.push(`${who} nhận ${GROUP_NAME[res.assign]}`);
    if (res.messages) {
      for (const m of res.messages) {
        if (!/^Bạn nhận\b/.test(m)) msgs.push(m);
      }
    }
  } else if (res.messages) {
    msgs.push(...res.messages);
  }
  if (res.respot8) msgs.push('Bi số 8 xuống lỗ trong cú phá – đặt lại lên chấm cuối bàn');

  updatePlayers();
  if (st.winner !== null) {
    G.phase = 'over'; sound.play({ type: 'win' });
    syncLock();
    showMatchResult();
    return;
  }
  if (res.foul) sound.play({ type: 'foul' });
  if (res.foul) msgs.push(`${names()[other(st.current)]} phạm quy → ${names()[st.current]} được đặt bi cái tự do`);
  else if (res.switchTurn) msgs.push(`Hết lượt ${who}`);
  else msgs.push(`${who} tiếp tục đánh`);
  beginTurn(true, msgs.join(' · '), res.foul ? 'foul' : 'good', { switched: shooterIdx !== st.current });
}

function showMatchResult() {
  const st = G.st, w = st.winner;
  const count = (p) => { const g = st.groups[p]; return g ? G.balls.filter((b) => b.id && groupOf(b.id) === g && b.state !== 'play').length : 0; };
  if (G.online) { G.online.rematchAsked = false; G.online.opponentRematch = false; }
  ui.showResult(`🏆 ${names()[w]} chiến thắng!`, st.winReason,
    [{ label: `${names()[0]} – bi đã ăn`, value: count(0) }, { label: `${names()[1]} – bi đã ăn`, value: count(1) }]);
  ui.hideBanner();
}

// ----------------------------------------------------------------- luồng Online (Host/Guest)
function hostStartOnlineMatch(isRematch = false) {
  const starter = isRematch ? 1 - (G.online?.starter ?? 0) : 0;
  const rules = normalizeRoomRules(G.online?.rules ?? net.meta?.rules);
  G.opts = { mode: 'online' };
  G.online = {
    room: net.room,
    role: 0,
    clientId: net.clientId,
    connected: net.connected,
    opponentOnline: true,
    rules,
    rematchAsked: false,
    opponentRematch: false,
    shotSeq: 0,
    activeSeq: 0,
    pendingShotResult: null,
    waitingShotResult: false,
    resultArrivedAt: 0,
    starter,
  };
  if (!isRematch) ui.resetOnlineChat();
  ui.hide('matchSetup'); ui.hide('result'); ui.resetOnlineSetup();
  enterGame('match');
  G.balls = rackBalls(); newWorld(); G.st = newMatchState(); G.st.current = starter; sc.setZone(null);
  G.balls[0].state = 'play'; putBall(0, HEAD_X - 0.3, 0); G.aim.angle = 0;
  net.sendMatchStart({ balls: serializeBalls(G.balls), st: serializeState(G.st), starter, rules });
  updateOnlineHud();
  updatePlayers();
  beginTurn(true, !isRematch && !rules.allowAimAssist ? 'Luật phòng: Đường ngắm Tắt (Cấm)' : '', 'good');
}

function applyMatchStart(msg) {
  ui.hide('matchSetup'); ui.hide('result'); ui.resetOnlineSetup();
  G.opts = { mode: 'online' };
  const rules = normalizeRoomRules(msg.rules ?? G.online?.rules ?? net.meta?.rules);
  if (!G.online) {
    G.online = {
      room: net.room, role: 1, clientId: net.clientId,
      connected: net.connected, opponentOnline: true,
      rules,
      rematchAsked: false, opponentRematch: false,
      shotSeq: 0, activeSeq: 0, pendingShotResult: null,
      waitingShotResult: false, resultArrivedAt: 0, starter: msg.starter ?? 0,
    };
  } else {
    G.online.rules = rules;
    G.online.rematchAsked = false; G.online.opponentRematch = false;
    G.online.shotSeq = 0; G.online.activeSeq = 0;
    G.online.pendingShotResult = null; G.online.waitingShotResult = false;
    G.online.resultArrivedAt = 0; G.online.starter = msg.starter ?? 0;
  }
  enterGame('match');
  const b = deserializeBalls(msg.balls);
  G.balls = b || rackBalls();
  newWorld();
  G.st = deserializeState(msg.st) || newMatchState();
  sc.setZone(null); G.aim.angle = 0;
  updateOnlineHud();
  updatePlayers();
  beginTurn(true, !rules.allowAimAssist ? 'Luật phòng: Đường ngắm Tắt (Cấm)' : '', 'good');
}

async function createOnlineRoom(opts = {}) {
  const allowAimAssist = opts?.allowAimAssist !== false;
  ui.setOnlineCreateState({ busy: true, allowAimAssist });
  ui.setOnlineJoinState({ busy: false, msg: '', kind: '' });
  try {
    const res = await net.createRoom({ rules: { allowAimAssist } });
    ui.setOnlineCreateState({
      busy: false,
      room: res.room,
      allowAimAssist: res.rules.allowAimAssist,
      statusText: 'Đang chờ người chơi 2… (1/2) · Tự hủy sau 3h không hoạt động',
    });
  } catch (err) {
    ui.setOnlineCreateState({ busy: false, room: null, allowAimAssist });
    ui.setOnlineJoinState({ busy: false, msg: err?.message || 'Không thể tạo phòng', kind: 'err' });
  }
}

async function joinOnlineRoom(rawCode) {
  const clean = normalizeRoomCode(rawCode);
  if (!isValidRoomCode(clean)) {
    ui.setOnlineJoinState({ busy: false, msg: 'Vui lòng nhập đủ 6 chữ số mã phòng', kind: 'err' });
    return;
  }
  ui.setOnlineJoinState({ busy: true, msg: 'Đang kết nối vào phòng…', kind: '' });
  try {
    const res = await net.joinRoom(clean);
    const rules = normalizeRoomRules(res.rules);
    G.opts = { mode: 'online' };
    G.online = {
      room: res.room,
      role: 1,
      clientId: res.clientId,
      connected: true,
      opponentOnline: true,
      rules,
      rematchAsked: false,
      opponentRematch: false,
      shotSeq: 0,
      activeSeq: 0,
      pendingShotResult: null,
      waitingShotResult: false,
      resultArrivedAt: 0,
      starter: 0,
    };
    if (!res.reconnect) ui.resetOnlineChat();
    ui.hide('matchSetup'); ui.resetOnlineSetup();
    const ruleLabel = rules.allowAimAssist ? 'Đường ngắm Bật' : 'Đường ngắm Tắt (Cấm)';
    if (res.reconnect && res.balls && res.st) {
      enterGame('match');
      G.balls = deserializeBalls(res.balls) || rackBalls();
      newWorld();
      G.st = deserializeState(res.st) || newMatchState();
      sc.setZone(null);
      updateOnlineHud();
      updatePlayers();
      if (G.st.winner !== null) { G.phase = 'over'; syncLock(); showMatchResult(); }
      else beginTurn(true, `Đã kết nối lại bàn đấu (${ruleLabel})`, 'good');
    } else {
      enterGame('match');
      G.balls = rackBalls(); newWorld(); G.st = newMatchState(); G.phase = 'reconciling';
      sc.setZone(null);
      updateOnlineHud();
      updatePlayers();
      syncLock();
      ui.banner(`Đã vào phòng ${formatRoomCode(res.room)} (${ruleLabel})! Đang đồng bộ bàn đấu…`, 'good', 0);
    }
  } catch (err) {
    ui.setOnlineJoinState({ busy: false, msg: err?.message || 'Không thể vào phòng', kind: 'err' });
  }
}

net.on('guestJoined', ({ reconnect }) => {
  if (!reconnect) {
    hostStartOnlineMatch(false);
  } else if (G.online) {
    G.online.opponentOnline = true;
    updateOnlineHud();
    syncLock();
    ui.banner('Đối thủ đã kết nối lại!', 'good', 3000);
  }
});

net.on('connection', ({ connected }) => {
  if (!G.online) return;
  G.online.connected = Boolean(connected);
  updateOnlineHud();
  syncLock();
  if (!connected) {
    ui.banner('Mất kết nối máy chủ – đang thử kết nối lại…', 'foul', 0);
  } else {
    ui.banner('Đã kết nối lại máy chủ!', 'good', 2500);
  }
});

net.on('presence', ({ online, left }) => {
  if (!G.online) return;
  G.online.opponentOnline = Boolean(online);
  updateOnlineHud();
  syncLock();
  if (!online) {
    ui.banner(left ? 'Đối thủ đã rời phòng' : 'Đối thủ mất kết nối – đang chờ kết nối lại…', 'foul', 0);
  } else if (G.mode === 'match' && G.phase !== 'over') {
    ui.banner('Đối thủ đã kết nối lại!', 'good', 2500);
  }
});

net.on('expired', ({ msg }) => {
  toLobby(false);
  ui.banner(msg || 'Phòng đã tự động đóng sau 3 giờ không hoạt động', 'foul', 6000);
});

net.on('closed', ({ msg }) => {
  toLobby(false);
  ui.banner(msg || 'Chủ phòng đã đóng phòng', 'foul', 5000);
});

net.on('message', (msg) => {
  if (!msg || !msg.type) return;
  if (msg.type === 'match_start') {
    applyMatchStart(msg);
    return;
  }
  if (msg.type === 'rematch_req') {
    if (!G.online || G.opts.mode !== 'online') return;
    G.online.opponentRematch = true;
    if (G.online.role === 0 && G.online.rematchAsked) {
      hostStartOnlineMatch(true);
    } else {
      ui.setRematchState({ msg: 'Đối thủ muốn đấu lại! Bấm "Đấu lại" để bắt đầu.', waiting: false, kind: 'ok' });
    }
    return;
  }
  if (G.mode !== 'match' || G.opts.mode !== 'online' || !G.online) return;

  if (msg.type === 'chat') {
    const clean = String(msg.text ?? '').trim().slice(0, 200).trim();
    if (clean) ui.appendChatMessage({ self: false, text: clean });
    return;
  }
  if (msg.type === 'emoji') {
    const clean = String(msg.emoji ?? '').trim();
    if (clean && clean.length <= 8) ui.showEmojiToast(1 - G.online.role, clean);
    return;
  }
  if (msg.type === 'aim') {
    if (humanTurn() || (G.phase !== 'aim' && G.phase !== 'placing')) return;
    G.aim.angle = msg.angle;
    setPower(msg.power);
    setHit(msg.a, msg.b);
    setElev(msg.elev);
    return;
  }
  if (msg.type === 'place_preview') {
    if (humanTurn() || !G.st?.ballInHand) return;
    cue().state = 'placing';
    cue().x = msg.x;
    cue().z = msg.z;
    G.phase = 'placing';
    sc.placeRing.userData.ok = validCuePos(G.balls, cue().x, cue().z, G.st.isBreak);
    return;
  }
  if (msg.type === 'place_confirm') {
    if (humanTurn()) return;
    cue().state = 'play';
    putBall(0, msg.x, msg.z);
    if (G.st) G.st.ballInHand = false;
    G.phase = 'aim';
    pointAtNearest();
    ui.hideBanner();
    sound.play({ type: 'ui' });
    syncLock();
    return;
  }
  if (msg.type === 'shot') {
    handleRemoteShot(msg);
    return;
  }
  if (msg.type === 'shot_result') {
    if (G.st && G.st.current === G.online.role && G.phase !== 'reconciling') return;
    if (msg.seq < G.online.activeSeq) return;
    if (G.phase === 'reconciling' || (G.phase === 'aim' && !humanTurn())) {
      applyAuthoritativeShotResult(msg);
    } else {
      G.online.pendingShotResult = msg;
      G.online.resultArrivedAt = performance.now();
    }
  }
});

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
  if (G.phase === 'placing' && humanTurn() && g) { G.pointer = e; updatePlacing(); tryPlace(); return; }
  if (G.phase === 'aim' && humanTurn()) { dragAim = { x: e.clientX }; canvas.setPointerCapture(e.pointerId); }
});
canvas.addEventListener('pointermove', (e) => {
  G.pointer = e;
  if (G.grabbed !== null) {
    const g = ground(e); if (g && validSpot(G.grabbed, g.x, g.z)) { G.balls[G.grabbed].x = g.x; G.balls[G.grabbed].z = g.z; }
    return;
  }
  if (dragAim && G.phase === 'aim' && humanTurn()) {
    const dx = e.clientX - dragAim.x; dragAim.x = e.clientX;
    G.aim.angle += dx * 0.0035 * (e.shiftKey ? 0.12 : 1);
    scheduleAimSync();
  }
});
canvas.addEventListener('pointerup', () => { dragAim = null; G.grabbed = null; });
function tryPlace() {
  if (!humanTurn()) return;
  const st = G.st; const x = cue().x, z = cue().z;
  if (!validCuePos(G.balls, x, z, st.isBreak)) { ui.banner('Vị trí không hợp lệ (trùng bi hoặc ngoài vùng cho phép)', 'foul', 1800); return; }
  clearTimeout(placeSyncTimer); placeSyncTimer = 0;
  cue().state = 'play'; putBall(0, x, z); st.ballInHand = false; G.phase = 'aim'; pointAtNearest(); ui.hideBanner();
  sound.play({ type: 'ui' });
  syncLock();
  if (G.opts.mode === 'online' && G.online) {
    net.sendPlaceConfirm({ x, z });
    scheduleAimSync(true);
  }
}

const keys = new Set();
window.addEventListener('keydown', (e) => {
  if (isTextInput(e.target) || isTextInput(document.activeElement)) {
    if (e.key === 'Escape') {
      const active = isTextInput(document.activeElement) ? document.activeElement : e.target;
      if (active?.id === 'chatInput') active.blur();
    }
    return;
  }
  sound.init();
  if (overlayOpen()) return;
  if (e.target && (e.target.tagName === 'SELECT')) { if (e.key.length === 1 || e.key === ' ') e.target.blur(); }
  const k = e.key.toLowerCase();
  if (e.ctrlKey && k === 'z') { e.preventDefault(); undoShot(); return; }
  if (k === ' ') { e.preventDefault(); if (!e.repeat && G.phase === 'aim' && humanTurn()) { G.charging = true; G.powerDrag = false; } return; }
  if (k === 'escape') { if (G.phase === 'aim' && humanTurn()) { resetAim(); scheduleAimSync(true); } return; }
  if (k === 'c' && !e.repeat) { rig.cycle(); return; }
  if (['1', '2', '3', '4'].includes(k)) { rig.setMode(CAM_MODES[+k - 1]); return; }
  if (k === 'r') { if (G.phase === 'aim' && humanTurn()) { setHit(0, 0); scheduleAimSync(true); } return; }
  keys.add(k);
});
window.addEventListener('keyup', (e) => {
  const k = e.key.toLowerCase(); keys.delete(k);
  if (isTextInput(e.target) || isTextInput(document.activeElement)) return;
  if (k === ' ' && G.charging) { G.charging = false; if (G.phase === 'aim' && humanTurn() && G.aim.power >= 0.01) fire(); else resetAim(); }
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
ui.on('rematch', () => {
  if (G.opts.mode === 'local') {
    const starter = nextLocalStarter(G.opts.starter ?? 0);
    const localNames = Array.isArray(G.opts.names) ? [...G.opts.names] : [...DEFAULT_LOCAL_NAMES];
    ui.hide('result');
    startMatch({ mode: 'local', names: localNames, starter }, `Ván mới · ${localNames[starter]} phá bi trước`);
    return;
  }
  if (G.opts.mode !== 'online') {
    ui.hide('result');
    startMatch(G.opts);
    return;
  }
  if (!G.online) return;
  if (!G.online.connected || !G.online.opponentOnline) {
    ui.setRematchState({ msg: 'Đối thủ đang ngoại tuyến, không thể đấu lại.', waiting: false, kind: 'err' });
    return;
  }
  G.online.rematchAsked = true;
  net.sendRematchReq({ clientId: G.online.clientId });
  if (G.online.role === 0 && G.online.opponentRematch) {
    hostStartOnlineMatch(true);
  } else {
    ui.setRematchState({ msg: 'Đã gửi yêu cầu đấu lại · Đang chờ đối thủ xác nhận…', waiting: true });
  }
});
ui.on('toLobby', () => toLobby(true));
ui.on('createRoom', (opts) => { sound.init(); createOnlineRoom(opts); });
ui.on('cancelRoom', async () => { await net.leaveRoom(); ui.resetOnlineSetup(); clearRoomUrlParam(); });
ui.on('setupBack', async () => { if (net.room) { await net.leaveRoom(); ui.resetOnlineSetup(); } clearRoomUrlParam(); });
ui.on('joinRoom', (code) => { sound.init(); joinOnlineRoom(code); });
ui.on('chatFocus', () => keys.clear());
ui.on('sendChat', (text) => {
  if (G.mode !== 'match' || G.opts.mode !== 'online' || !G.online) return;
  const clean = String(text ?? '').trim().slice(0, 200).trim();
  if (!clean) return;
  ui.appendChatMessage({ self: true, text: clean });
  net.sendChat(clean).catch(() => {});
});
ui.on('sendEmoji', (emoji) => {
  if (G.mode !== 'match' || G.opts.mode !== 'online' || !G.online) return;
  const clean = String(emoji ?? '').trim();
  if (!clean || clean.length > 8) return;
  ui.showEmojiToast(G.online.role, clean);
  net.sendEmoji(clean).catch(() => {});
});

ui.on('toggleSound', () => { sound.init(); sound.setMuted(!sound.muted); ui.setSound(!sound.muted); });
ui.on('hit', (a, b) => {
  if (!humanTurn() || (G.mode === 'match' && G.phase !== 'aim')) return;
  G.aim.a = a; G.aim.b = b;
  scheduleAimSync();
});
ui.on('elev', (e) => {
  if (!humanTurn() || (G.mode === 'match' && G.phase !== 'aim')) return;
  setElev(e);
  scheduleAimSync();
});
ui.on('cam', (m) => rig.setMode(m));
ui.on('toggleAction', () => { rig.actionEnabled = !rig.actionEnabled; ui.setToggle('btnAction', rig.actionEnabled); });
ui.on('toggleAim', () => {
  if (!isAimAssistAllowed()) {
    syncAimAssistUi();
    return;
  }
  G.aimAssistPref = !G.aimAssistPref;
  syncAimAssistUi();
});
ui.on('toggleBridge', () => { G.showBridge = !G.showBridge; ui.setToggle('btnBridge', G.showBridge, 'Cầu tay'); });
ui.on('undo', undoShot);
ui.on('resetDrill', () => { if (G.phase === 'moving' || G.phase === 'striking') return; const u = G.undo; G.undo = []; loadDrill(G.drillIdx); G.undo = u.length ? u : []; });
ui.on('toggleMove', () => { G.moveTool = !G.moveTool; ui.setMoveTool(G.moveTool); ui.banner(G.moveTool ? 'Chế độ đặt lại bi: kéo bất kỳ viên bi nào để đổi vị trí' : 'Đã tắt chế độ đặt lại bi', '', 2500); });
ui.on('drillStep', (d) => { if (G.phase !== 'moving') loadDrill(G.drillIdx + d); });
ui.on('drillPick', (id) => { const i = DRILLS.findIndex((x) => x.id === id); if (i >= 0 && G.phase !== 'moving') loadDrill(i); });
ui.on('powerStart', () => { if (G.phase === 'aim' && humanTurn()) G.powerDrag = true; });
ui.on('power', (p) => { if (G.powerDrag && G.phase === 'aim' && humanTurn()) { setPower(p); scheduleAimSync(); } });
ui.on('powerRelease', () => { if (!G.powerDrag) return; G.powerDrag = false; if (G.phase === 'aim' && humanTurn() && G.aim.power >= 0.01) fire(); else { resetAim(); scheduleAimSync(true); } });
ui.on('powerCancel', () => { G.powerDrag = false; resetAim(); scheduleAimSync(true); });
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
    let moved = false;
    if (keys.has('a') || keys.has('arrowleft')) { G.aim.angle -= 1.3 * dt * sh; moved = true; }
    if (keys.has('d') || keys.has('arrowright')) { G.aim.angle += 1.3 * dt * sh; moved = true; }
    if (keys.has('w')) { setElev(G.aim.elev + 30 * dt); moved = true; }
    if (keys.has('s')) { setElev(G.aim.elev - 30 * dt); moved = true; }
    if (G.charging) { setPower(Math.min(1, G.aim.power + dt * 0.55)); moved = true; }
    if (moved) scheduleAimSync();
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
    if (G.online?.pendingShotResult && G.online.resultArrivedAt && performance.now() - G.online.resultArrivedAt > 450) {
      applyAuthoritativeShotResult(G.online.pendingShotResult);
    } else if (!G.world.isMoving() && n < 100) {
      G.acc = 0; finishShot();
    }
  }
  if (G.phase === 'placing') updatePlacing();
  if (G.mode === 'match' && G.phase === 'aim') updatePlayers_throttled();
}
function updatePlacing() {
  if (G.mode !== 'match' || G.opts.mode !== 'online' || humanTurn()) {
    const g = G.pointer && ground(G.pointer);
    if (g) {
      const c = cue(); c.state = 'placing';
      const lim = G.st.isBreak ? HEAD_X : HL - R;
      c.x = Math.max(-HL + R, Math.min(lim, g.x)); c.z = Math.max(-HW + R, Math.min(HW - R, g.z));
      schedulePlaceSync();
    }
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
    if (isAimAssistAllowed() && G.showAssist && G.phase !== 'striking' && !(G.phase === 'ai' && G.aiStage === 'think')) sc.showAim(computeAim(G.balls, G.aim.angle), G.mode === 'training');
    else sc.hideAim();
  } else { sc.hideCue(); if (G.phase !== 'moving') sc.hideAim(); }
  // vòng đặt bi
  const showRing = (G.phase === 'placing' && G.mode !== 'lobby');
  sc.placeRing.visible = showRing; sc.headLine.visible = showRing && G.st && G.st.isBreak;
  if (showRing) { sc.placeRing.position.set(c.x, 0.004, c.z); sc.placeRing.material.color.set(sc.placeRing.userData.ok ? 0x22c55e : 0xef4444); }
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
toLobby(false, false);
rig.setMode('pov');

// Tự động mở & vào phòng nếu URL có ?room=XXXXXX
const roomParam = normalizeRoomCode(new URLSearchParams(window.location.search).get('room') || '');
if (isValidRoomCode(roomParam)) {
  ui.openOnlineSetup(roomParam);
  joinOnlineRoom(roomParam);
}

requestAnimationFrame(frame);
