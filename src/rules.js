// Luật Bida 8 Bi quốc tế (rút gọn theo BCA/WPA) – bắt lỗi, nhóm bi, thắng/thua bi số 8.
import { groupOf, GROUP_NAME } from './constants.js';

export const other = (p) => 1 - p;

export function newMatchState() {
  return {
    current: 0,            // người chơi đang đánh (0 hoặc 1)
    groups: [null, null],  // 'solid' | 'stripe'
    isBreak: true,
    ballInHand: true,      // cú phá: đặt bi sau vạch đầu bàn
    winner: null, winReason: '',
    potted: [[], []],      // bi đã ăn của mỗi người
  };
}

export const ballsOnTable = (balls) => balls.filter((b) => b.id !== 0 && b.state === 'play');

export function legalTargets(balls, st) {
  const on = ballsOnTable(balls);
  const g = st.groups[st.current];
  if (!g) return on.filter((b) => b.id !== 8);
  const own = on.filter((b) => groupOf(b.id) === g);
  return own.length ? own : on.filter((b) => b.id === 8);
}

export function ownRemaining(balls, st, p = st.current) {
  const g = st.groups[p];
  if (!g) return null;
  return ballsOnTable(balls).filter((b) => groupOf(b.id) === g).length;
}

// log: sự kiện của cú đánh; balls: trạng thái bi TRƯỚC khi đánh (id->state) dạng mảng bi
export function evaluateShot(log, st, ballsBefore) {
  const cur = st.current;
  const res = { foul: false, reasons: [], switchTurn: false, ballInHand: false,
    winner: null, winReason: '', assign: null, respot8: false, pottedIds: [], messages: [] };
  const pocketed = log.filter((e) => e.type === 'pocket').map((e) => e.id);
  const first = log.find((e) => e.type === 'first');
  const cuePocketed = pocketed.includes(0);
  const objPocketed = pocketed.filter((id) => id !== 0);
  res.pottedIds = objPocketed;
  const myGroup = st.groups[cur];
  const before = ballsBefore.filter((b) => b.id !== 0 && b.state === 'play');
  const myLeft = myGroup ? before.filter((b) => groupOf(b.id) === myGroup).length : null;
  const onEight = myGroup && myLeft === 0;

  if (cuePocketed) { res.foul = true; res.reasons.push('Bi cái rơi xuống lỗ (Scratch)'); }
  if (!first) { res.foul = true; res.reasons.push('Đánh trượt: bi cái không chạm bi nào'); }
  else {
    const g = groupOf(first.ball);
    let legal = true;
    if (st.isBreak) legal = true;
    else if (!myGroup) legal = g !== 'eight';
    else if (onEight) legal = g === 'eight';
    else legal = g === myGroup;
    if (!legal) {
      res.foul = true;
      if (!myGroup && g === 'eight') res.reasons.push('Chạm bi số 8 trước khi mở bàn');
      else if (onEight) res.reasons.push('Phải đánh bi số 8 trước (đã hết nhóm bi của bạn)');
      else res.reasons.push(g === 'eight' ? 'Chạm bi số 8 trước khi ăn hết nhóm bi của mình'
        : 'Chạm bi nhóm đối thủ trước');
    }
  }
  // Phải có bi chạm băng hoặc xuống lỗ sau va chạm đầu tiên
  if (first) {
    const afterFirst = log.slice(log.indexOf(first));
    const rails = new Set(afterFirst.filter((e) => e.type === 'cushion' && e.id !== 0).map((e) => e.id));
    const cueRail = afterFirst.some((e) => e.type === 'cushion' && e.id === 0);
    if (st.isBreak) {
      if (objPocketed.length === 0 && rails.size < 4 && !cuePocketed) {
        res.foul = true; res.reasons.push('Cú phá không hợp lệ: cần ít nhất 4 bi chạm băng hoặc có bi xuống lỗ');
      }
    } else if (!res.foul && objPocketed.length === 0 && rails.size === 0 && !cueRail) {
      res.foul = true; res.reasons.push('Không có bi nào chạm băng hoặc xuống lỗ sau va chạm');
    }
  }

  // Bi số 8
  if (objPocketed.includes(8)) {
    if (st.isBreak) { res.respot8 = true; }
    else if (res.foul || cuePocketed || !onEight) {
      res.winner = other(cur);
      res.winReason = cuePocketed ? 'Đánh rơi bi số 8 cùng lúc với bi cái'
        : !onEight ? 'Đánh rơi bi số 8 khi chưa ăn hết nhóm bi của mình' : 'Phạm quy khi ăn bi số 8';
    } else { res.winner = cur; res.winReason = 'Ăn bi số 8 hợp lệ'; }
  } else if (onEight && res.foul === false && false) { /* giữ chỗ */ }

  // Gán nhóm sau cú phá
  const legalPot = objPocketed.filter((id) => id !== 8);
  if (!st.isBreak && !myGroup && !res.foul && legalPot.length) {
    const g = groupOf(legalPot[0]);
    res.assign = g;
    res.messages.push(`Bạn nhận ${GROUP_NAME[g]}`);
  }
  const eff = res.assign || myGroup;
  let continues = false;
  if (!res.foul) {
    if (st.isBreak) continues = objPocketed.some((id) => id !== 8);
    else if (!eff) continues = false;
    else continues = legalPot.some((id) => groupOf(id) === eff) || (onEight && objPocketed.includes(8) && res.winner === cur);
  }
  if (res.foul) { res.switchTurn = true; res.ballInHand = true; }
  else res.switchTurn = !continues;
  return res;
}

// Áp kết quả vào trạng thái trận
export function applyResult(st, res) {
  const cur = st.current;
  if (res.assign) {
    st.groups[cur] = res.assign;
    st.groups[other(cur)] = res.assign === 'solid' ? 'stripe' : 'solid';
  }
  for (const id of res.pottedIds) {
    if (id === 8) continue;
    const g = groupOf(id);
    const owner = st.groups[0] === g ? 0 : st.groups[1] === g ? 1 : cur;
    st.potted[owner].push(id);
  }
  st.isBreak = false;
  if (res.winner !== null) { st.winner = res.winner; st.winReason = res.winReason; return; }
  if (res.switchTurn) st.current = other(cur);
  st.ballInHand = res.ballInHand;
}
