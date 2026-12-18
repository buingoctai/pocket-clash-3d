// Kiểm thử tự động chế độ 2 Người Chơi Offline (src/local.js + mô phỏng trận đấu + kiểm tra an toàn tĩnh).
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {
  DEFAULT_LOCAL_NAMES,
  MAX_PLAYER_NAME_LEN,
  LOCAL_NAMES_STORAGE_KEY,
  normalizePlayerName,
  validateLocalNames,
  swapLocalNames,
  loadSavedLocalNames,
  saveLocalNames,
  nextLocalStarter,
} from '../src/local.js';
import { GROUP_NAME } from '../src/constants.js';
import { newMatchState, evaluateShot, applyResult } from '../src/rules.js';
import { World, applyShot, runUntilStill, cloneBalls } from '../src/physics.js';
import { rackBalls, emptyBalls, place } from '../src/training.js';

// ----------------------------------------------------------------- 1. Unit tests cho src/local.js
{
  assert.deepEqual(DEFAULT_LOCAL_NAMES, ['Người chơi 1', 'Người chơi 2']);
  assert.equal(MAX_PLAYER_NAME_LEN, 24);
  assert.equal(LOCAL_NAMES_STORAGE_KEY, 'pocket-clash-3d:local-names');

  // normalizePlayerName: trim, collapse spaces, max 24 chars, Vietnamese diacritics, fallback
  assert.equal(normalizePlayerName('   Minh   Anh   ', 'Fallback'), 'Minh Anh');
  assert.equal(normalizePlayerName('\t\n  Nguyễn   Hoàng\tQuân \n', 'Fallback'), 'Nguyễn Hoàng Quân');
  assert.equal(normalizePlayerName('   ', 'Người chơi 1'), 'Người chơi 1');
  assert.equal(normalizePlayerName('', 'Người chơi 2'), 'Người chơi 2');
  assert.equal(normalizePlayerName(null, 'Người chơi 1'), 'Người chơi 1');
  assert.equal(normalizePlayerName(undefined, 'Người chơi 2'), 'Người chơi 2');

  const longName = 'Nguyễn Hoàng Anh Quân 1234567890';
  const cut = normalizePlayerName(longName, 'Fallback');
  assert.equal(cut.length, MAX_PLAYER_NAME_LEN);
  assert.equal(cut, longName.slice(0, MAX_PLAYER_NAME_LEN).trim());

  // Cắt rơi đúng vào khoảng trắng cuối cùng vẫn trim gọn
  const cutSpace = normalizePlayerName('A'.repeat(23) + ' BCDEF', 'Fallback');
  assert.equal(cutSpace, 'A'.repeat(23));

  // validateLocalNames: hợp lệ, rỗng dùng mặc định, trùng tên (case-insensitive & tiếng Việt), trùng mặc định
  const vValid = validateLocalNames('  An  ', '  Bình  ');
  assert.equal(vValid.ok, true);
  assert.equal(vValid.error, '');
  assert.deepEqual(vValid.names, ['An', 'Bình']);

  const vDefaults = validateLocalNames('', '   ');
  assert.equal(vDefaults.ok, true);
  assert.equal(vDefaults.error, '');
  assert.deepEqual(vDefaults.names, ['Người chơi 1', 'Người chơi 2']);

  const vDupExact = validateLocalNames('Hùng', 'Hùng');
  assert.equal(vDupExact.ok, false);
  assert.equal(vDupExact.error, 'Tên hai người chơi không được trùng nhau để tránh nhầm lẫn.');

  const vDupCaseVi = validateLocalNames('  Đạt   Nguyễn ', 'đạt nguyễn');
  assert.equal(vDupCaseVi.ok, false);
  assert.equal(vDupCaseVi.error, 'Tên hai người chơi không được trùng nhau để tránh nhầm lẫn.');

  // 1 ô trống sẽ fallback sang Người chơi 1 / Người chơi 2 -> trùng với ô còn lại phải bị chặn
  const vDupDefault1 = validateLocalNames('', 'người chơi 1');
  assert.equal(vDupDefault1.ok, false);
  assert.equal(vDupDefault1.error, 'Tên hai người chơi không được trùng nhau để tránh nhầm lẫn.');

  const vDupDefault2 = validateLocalNames('NGƯỜI CHƠI 2', '');
  assert.equal(vDupDefault2.ok, false);
  assert.equal(vDupDefault2.error, 'Tên hai người chơi không được trùng nhau để tránh nhầm lẫn.');

  // Tên chứa ký tự HTML đặc biệt vẫn hợp lệ về mặt dữ liệu (hiển thị an toàn nhờ textContent)
  const vXss = validateLocalNames('<script>alert(1)</script>', '<img onerror=alert(2)>');
  assert.equal(vXss.ok, true);
  assert.equal(vXss.names[0].length <= MAX_PLAYER_NAME_LEN, true);

  // swapLocalNames
  assert.deepEqual(swapLocalNames('An', 'Bình'), ['Bình', 'An']);
  assert.deepEqual(swapLocalNames('', 'Bình'), ['Bình', '']);
  assert.deepEqual(swapLocalNames('An', ''), ['', 'An']);

  // loadSavedLocalNames / saveLocalNames với mock storage
  const mem = new Map();
  const mockStore = {
    getItem: (k) => (mem.has(k) ? mem.get(k) : null),
    setItem: (k, v) => { mem.set(k, String(v)); },
  };
  assert.deepEqual(loadSavedLocalNames(mockStore), { p1: '', p2: '' });
  assert.equal(saveLocalNames(['Minh', 'Tuấn'], mockStore), true);
  assert.deepEqual(loadSavedLocalNames(mockStore), { p1: 'Minh', p2: 'Tuấn' });

  // Dữ liệu lỗi JSON -> không ném ngoại lệ
  mem.set(LOCAL_NAMES_STORAGE_KEY, '{bad json');
  assert.deepEqual(loadSavedLocalNames(mockStore), { p1: '', p2: '' });

  // Storage bị khóa / ném lỗi -> an toàn
  const brokenStore = {
    getItem: () => { throw new Error('SecurityError'); },
    setItem: () => { throw new Error('QuotaExceededError'); },
  };
  assert.deepEqual(loadSavedLocalNames(brokenStore), { p1: '', p2: '' });
  assert.equal(saveLocalNames(['An', 'Bình'], brokenStore), false);
  assert.deepEqual(loadSavedLocalNames(null), { p1: '', p2: '' });
  assert.equal(saveLocalNames(['An', 'Bình'], null), false);

  // nextLocalStarter
  assert.equal(nextLocalStarter(0), 1);
  assert.equal(nextLocalStarter(1), 0);

  console.log('t7 unit checks (src/local.js): OK');
}

// ----------------------------------------------------------------- 2. Integration logic tests: mô phỏng trận 2 người offline
{
  const setup = validateLocalNames('Lan', 'Huy');
  assert.equal(setup.ok, true);
  const playerNames = setup.names;
  let starter = 0;

  // Khởi tạo ván 1: Lan (P0) phá bi
  const st = newMatchState();
  st.current = starter;
  const balls = rackBalls(() => 0.42);
  assert.equal(st.current, 0);
  assert.equal(st.isBreak, true);
  assert.equal(st.ballInHand, true);

  // Cú 1 (Break): Lan phá bi hợp lệ, ăn bi số 1 (trơn) -> Lan tiếp tục đánh, bàn vẫn mở
  st.ballInHand = false;
  const breakBefore = cloneBalls(balls);
  balls[1].state = 'pocketed';
  const breakLog = [
    { type: 'first', ball: 1 },
    { type: 'cushion', id: 2 },
    { type: 'cushion', id: 5 },
    { type: 'cushion', id: 9 },
    { type: 'cushion', id: 12 },
    { type: 'pocket', id: 1 },
  ];
  const breakRes = evaluateShot(breakLog, st, breakBefore);
  assert.equal(breakRes.foul, false);
  assert.equal(breakRes.switchTurn, false);
  assert.equal(breakRes.assign, null);
  applyResult(st, breakRes);
  assert.equal(st.isBreak, false);
  assert.equal(st.current, 0);
  assert.deepEqual(st.groups, [null, null]);

  // Cú 2 (Mở bàn): Lan ăn bi số 2 (Bi Trơn) -> Lan nhận Bi Trơn, Huy nhận Bi Sọc, Lan tiếp tục đánh
  const openBefore = cloneBalls(balls);
  balls[2].state = 'pocketed';
  const openLog = [
    { type: 'first', ball: 2 },
    { type: 'pocket', id: 2 },
  ];
  const openRes = evaluateShot(openLog, st, openBefore);
  assert.equal(openRes.foul, false);
  assert.equal(openRes.assign, 'solid');
  assert.equal(openRes.switchTurn, false);
  const assignBanner = `${playerNames[st.current]} nhận ${GROUP_NAME[openRes.assign]}`;
  assert.equal(assignBanner, 'Lan nhận Bi Trơn');
  applyResult(st, openRes);
  assert.deepEqual(st.groups, ['solid', 'stripe']);
  assert.equal(st.current, 0);

  // Cú 3 (Trượt): Lan chạm bi số 3 + chạm băng, không vào lỗ -> đổi lượt sang Huy (P1)
  const missBefore = cloneBalls(balls);
  const missLog = [
    { type: 'first', ball: 3 },
    { type: 'cushion', id: 3 },
  ];
  const missRes = evaluateShot(missLog, st, missBefore);
  assert.equal(missRes.foul, false);
  assert.equal(missRes.switchTurn, true);
  assert.equal(missRes.ballInHand, false);
  applyResult(st, missRes);
  assert.equal(st.current, 1);
  assert.equal(st.ballInHand, false);

  // Cú 4 (Phạm quy của Huy): Huy đánh bi cái rơi lỗ (Scratch) -> đổi lượt về Lan + Ball in Hand
  const foulBefore = cloneBalls(balls);
  balls[0].state = 'pocketed';
  const foulLog = [
    { type: 'first', ball: 9 },
    { type: 'pocket', id: 0 },
  ];
  const foulRes = evaluateShot(foulLog, st, foulBefore);
  assert.equal(foulRes.foul, true);
  assert.equal(foulRes.switchTurn, true);
  assert.equal(foulRes.ballInHand, true);
  applyResult(st, foulRes);
  assert.equal(st.current, 0);
  assert.equal(st.ballInHand, true);

  // Cú 5 (Kết thúc ván bi 8 hợp lệ): Lan đã ăn hết Bi Trơn (3..7) và ăn bi số 8 -> Lan thắng
  st.ballInHand = false;
  balls[0].state = 'play';
  for (const id of [3, 4, 5, 6, 7]) balls[id].state = 'pocketed';
  const winBefore = cloneBalls(balls);
  balls[8].state = 'pocketed';
  const winLog = [
    { type: 'first', ball: 8 },
    { type: 'pocket', id: 8 },
  ];
  const winRes = evaluateShot(winLog, st, winBefore);
  assert.equal(winRes.foul, false);
  assert.equal(winRes.winner, 0);
  applyResult(st, winRes);
  assert.equal(st.winner, 0);

  // Đấu lại: luân phiên người phá bi sang Huy (1), rồi ván tiếp theo lại về Lan (0)
  starter = nextLocalStarter(starter);
  assert.equal(starter, 1);
  const rematchSt = newMatchState();
  rematchSt.current = starter;
  assert.equal(rematchSt.current, 1);
  assert.equal(rematchSt.isBreak, true);
  assert.equal(rematchSt.ballInHand, true);
  assert.equal(playerNames[rematchSt.current], 'Huy');
  assert.equal(nextLocalStarter(starter), 0);

  // Kiểm chứng vật lý thực tế: 1 cú đánh thẳng vào lỗ góc trên World
  const physBalls = emptyBalls();
  place(physBalls[0], 0.4, -0.35);
  place(physBalls[1], 0.85, -0.49);
  place(physBalls[8], -0.4, 0.2);
  const physSt = newMatchState();
  physSt.isBreak = false;
  physSt.ballInHand = false;
  physSt.current = 1; // người chơi 2 trực tiếp đánh
  const physBefore = cloneBalls(physBalls);
  const w = new World(physBalls);
  const angle = Math.atan2(physBalls[1].z - physBalls[0].z, physBalls[1].x - physBalls[0].x);
  applyShot(w, { angle, power: 0.45, a: 0, b: 0, elev: 0 });
  runUntilStill(w, 20);
  const physRes = evaluateShot(w.log, physSt, physBefore);
  applyResult(physSt, physRes);
  assert.equal(w.log.some((e) => e.type === 'first' && e.ball === 1), true);

  console.log('t7 integration checks (2P offline match loop): OK');
}

// ----------------------------------------------------------------- 3. Static safety checks
{
  const htmlSrc = fs.readFileSync(new URL('../index.html', import.meta.url), 'utf8');
  const uiSrc = fs.readFileSync(new URL('../src/ui.js', import.meta.url), 'utf8');
  const mainSrc = fs.readFileSync(new URL('../src/main.js', import.meta.url), 'utf8');
  const cssSrc = fs.readFileSync(new URL('../styles.css', import.meta.url), 'utf8');

  // index.html wiring
  assert.ok(/data-mode=["']ai["']/.test(htmlSrc), 'index.html must have data-mode="ai"');
  assert.ok(/data-mode=["']local["']/.test(htmlSrc), 'index.html must have data-mode="local"');
  assert.ok(/data-mode=["']online["']/.test(htmlSrc), 'index.html must have data-mode="online"');
  assert.ok(htmlSrc.includes('id="localBox"'), 'index.html must have #localBox');
  assert.ok(htmlSrc.includes('id="inputPlayer1"'), 'index.html must have #inputPlayer1');
  assert.ok(htmlSrc.includes('id="inputPlayer2"'), 'index.html must have #inputPlayer2');
  assert.ok(htmlSrc.includes('id="btnSwapNames"'), 'index.html must have #btnSwapNames');
  assert.ok(htmlSrc.includes('id="localNameError"'), 'index.html must have #localNameError');
  assert.ok(htmlSrc.includes('id="localBadge"'), 'index.html must have #localBadge');
  assert.ok(htmlSrc.includes('2 người offline chung máy'), 'Lobby card description must mention 2P offline');

  // src/ui.js XSS safety in showResult & setPlayers
  const showResultMatch = uiSrc.match(/showResult\s*\([^)]*\)\s*\{[\s\S]*?\n  \}/);
  assert.ok(showResultMatch, 'showResult method must exist in src/ui.js');
  assert.equal(showResultMatch[0].includes('innerHTML'), false, 'UI.showResult must NOT use innerHTML (XSS prevention)');
  assert.ok(showResultMatch[0].includes('textContent'), 'UI.showResult must use textContent');

  const setPlayersMatch = uiSrc.match(/setPlayers\s*\([^)]*\)\s*\{[\s\S]*?\n  \}/);
  assert.ok(setPlayersMatch, 'setPlayers method must exist in src/ui.js');
  assert.equal(setPlayersMatch[0].includes('innerHTML'), false, 'UI.setPlayers must NOT use innerHTML (XSS prevention)');
  assert.ok(setPlayersMatch[0].includes('pbadge'), 'UI.setPlayers must render P1/P2 badges');
  assert.ok(setPlayersMatch[0].includes('turn-pill'), 'UI.setPlayers must render active turn pill');
  assert.ok(setPlayersMatch[0].includes('inactive'), 'UI.setPlayers must toggle .inactive on waiting player card');

  // src/main.js state machine safety
  assert.ok(mainSrc.includes("const isAI = G.opts.mode === 'ai' && st.current === 1;"), 'beginTurn must only treat player 1 as AI in ai mode');
  assert.equal(mainSrc.includes("G.opts.mode !== 'online' && st.current === 1"), false, 'old AI check must be removed');
  assert.ok(mainSrc.includes("if (G.opts.mode === 'local') return true;"), 'humanTurn must return true in local mode');
  assert.ok(mainSrc.includes('setHit(0, 0)') && mainSrc.includes('setElev(0)'), 'beginTurn must reset spin and elevation on local turn switch');
  assert.ok(mainSrc.includes('${who} nhận ${GROUP_NAME[res.assign]}'), 'presentMatchShotOutcome must name the shooter on group assignment');
  assert.ok(mainSrc.includes('nextLocalStarter'), 'rematch must alternate local starter via nextLocalStarter');

  // styles.css design tokens & text selection in inputs
  assert.ok(cssSrc.includes('--p1-accent: #22C55E'), 'styles.css must define --p1-accent');
  assert.ok(cssSrc.includes('--p2-accent: #38BDF8'), 'styles.css must define --p2-accent');
  assert.ok(/\.local-input[\s\S]*user-select:\s*text/.test(cssSrc), '.local-input must enable user-select: text');

  console.log('t7 static & XSS safety checks: OK');
}

console.log('ALL t7 checks passed!');
