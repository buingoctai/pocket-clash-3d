// Xếp bi, bài tập luyện 3 cấp độ và tập tự do.
import { R, HL, HW, FOOT, HEAD_X } from './constants.js';
import { createBall } from './physics.js';

export function emptyBalls() { return Array.from({ length: 16 }, (_, i) => { const b = createBall(i); b.state = 'off'; return b; }); }

export function place(b, x, z) { Object.assign(b, { x, z, y: R, vx: 0, vy: 0, vz: 0, wx: 0, wy: 0, wz: 0, state: 'play', pocket: -1, sink: 0 }); }

// Xếp tam giác 15 bi: bi 8 ở giữa, 2 góc đáy gồm 1 trơn + 1 sọc
export function rackBalls(rng = Math.random) {
  const balls = emptyBalls();
  const shuffle = (a) => { for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rng() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
  const solids = shuffle([2, 3, 4, 5, 6, 7]), stripes = shuffle([9, 10, 11, 12, 13, 14, 15]);
  const cs = solids.pop(), cp = stripes.pop();                 // 2 góc đáy: 1 trơn + 1 sọc
  const rest = shuffle([...solids, ...stripes]);
  const layout = { '0,0': 1, '2,1': 8, '4,0': rng() < 0.5 ? cs : cp };
  layout['4,4'] = layout['4,0'] === cs ? cp : cs;
  const sp = 2 * R * 1.002;
  for (let r = 0; r < 5; r++) for (let c = 0; c <= r; c++) {
    const k = `${r},${c}`;
    const id = layout[k] !== undefined ? layout[k] : rest.pop();
    place(balls[id], FOOT.x + r * sp * Math.cos(Math.PI / 6), (c - r / 2) * sp);
  }
  place(balls[0], HEAD_X - 0.3, 0);
  return balls;
}

const d = (x, z) => ({ x, z });
const finalCue = (balls) => balls[0];
const potted = (balls, id) => balls[id].state === 'pocketed';

// Mỗi bài: setup(balls), check({log,balls,shot}) -> {done, msg}
export const DRILLS = [
  { id: '1.1', level: 1, title: 'Đánh thẳng vào lỗ góc',
    goal: 'Đưa bi số 1 vào lỗ góc phải phía trên.',
    tip: 'Nhắm bi cái, bi số 1 và lỗ góc thẳng hàng. Giữ điểm chạm ở tâm bi và dùng lực vừa phải.',
    setup: (b) => { place(b[0], 0.47, -0.165); place(b[1], 0.97, 0.335); },
    check: ({ balls }) => potted(balls, 1) && !potted(balls, 0) ? ok('Tuyệt vời! Bi số 1 đã vào lỗ.') : fail(balls) },
  { id: '1.2', level: 1, title: 'Đánh thẳng vào lỗ giữa',
    goal: 'Đưa bi số 2 vào lỗ giữa phía trên.',
    tip: 'Đánh thẳng theo đường dọc giữa bàn. Lực vừa đủ, đừng đánh quá mạnh.',
    setup: (b) => { place(b[0], 0, -0.4); place(b[2], 0, 0.1); },
    check: ({ balls }) => potted(balls, 2) && !potted(balls, 0) ? ok('Chính xác! Bi số 2 đã vào lỗ giữa.') : fail(balls) },
  { id: '1.3', level: 1, title: 'Kiểm soát lực đánh',
    goal: 'Ăn bi số 3 vào lỗ và dừng bi cái trong vòng tròn xanh.',
    tip: 'Dùng lực nhẹ: bi cái chỉ cần đẩy bi mục tiêu rồi dừng gần vị trí đó (Trô nhẹ hoặc tâm bi).',
    zone: { type: 'circle', x: 0, z: -0.02, r: 0.2 },
    setup: (b) => { place(b[0], 0, -0.45); place(b[3], 0, -0.1); },
    check: ({ balls }) => {
      if (!potted(balls, 3) || potted(balls, 0)) return fail(balls);
      const c = finalCue(balls); const inZone = Math.hypot(c.x - 0, c.z + 0.02) < 0.2;
      return inZone ? ok('Kiểm soát lực rất tốt!') : { done: false, msg: 'Bi số 3 vào lỗ nhưng bi cái chưa dừng trong vòng tròn. Thử giảm lực hoặc dùng Trô nhẹ.' };
    } },
  { id: '2.1', level: 2, title: 'Cule – bi cái chạy tiến',
    goal: 'Chạm bi số 4 rồi để bi cái lăn tiến vượt qua vạch đích (vàng) mà không rơi lỗ.',
    tip: 'Chạm phía TRÊN tâm bi cái (Cule) để sau va chạm bi cái tiếp tục lăn tiến. Dùng lực vừa phải.',
    zone: { type: 'line', axis: 'x', v: -0.2, past: 'gt' },
    setup: (b) => { place(b[0], -0.9, 0); place(b[4], -0.45, 0); },
    check: ({ balls, log }) => {
      const first = log.find((e) => e.type === 'first');
      if (!first || first.ball !== 4) return { done: false, msg: 'Bi cái phải chạm bi số 4 trước.' };
      if (potted(balls, 0)) return { done: false, msg: 'Bi cái rơi lỗ! Giảm lực hoặc giảm độ Cule.' };
      return balls[0].x > -0.2 ? ok('Cule thành công! Bi cái đã vượt vạch đích.') : { done: false, msg: 'Bi cái chưa vượt vạch đích. Hãy chạm cao hơn tâm bi (Cule) và tăng lực.' };
    } },
  { id: '2.2', level: 2, title: 'Trô bi – bi cái kéo lùi',
    goal: 'Chạm bi số 5 rồi kéo bi cái lùi về vùng mục tiêu (xanh) phía sau vị trí ban đầu.',
    tip: 'Chạm phía DƯỚI tâm bi cái (Trô bi) và đánh đủ mạnh để bi cái giật ngược lại.',
    zone: { type: 'line', axis: 'x', v: -0.75, past: 'lt' },
    setup: (b) => { place(b[0], -0.5, 0); place(b[5], -0.1, 0); },
    check: ({ balls, log }) => {
      const first = log.find((e) => e.type === 'first');
      if (!first || first.ball !== 5) return { done: false, msg: 'Bi cái phải chạm bi số 5 trước.' };
      if (potted(balls, 0)) return { done: false, msg: 'Bi cái rơi lỗ! Kiểm tra lại lực đánh.' };
      return balls[0].x < -0.75 ? ok('Trô bi hoàn hảo! Bi cái đã lùi về vùng mục tiêu.') : { done: false, msg: 'Bi cái chưa lùi đủ xa. Chạm thấp hơn tâm bi và tăng lực.' };
    } },
  { id: '3.1', level: 3, title: 'Áp-phê điều bi qua băng',
    goal: 'Ăn bi số 6 vào lỗ góc, dùng Áp-phê trái/phải và để bi cái chạm băng sau va chạm.',
    tip: 'Chọn điểm chạm lệch trái hoặc phải bi cái (Áp-phê). Sau khi chạm băng, bi cái sẽ đổi góc phản xạ.',
    needsEnglish: true,
    setup: (b) => { place(b[0], -0.6, 0.25); place(b[6], 0.3, 0.1); },
    check: ({ balls, log, shot }) => {
      if (!potted(balls, 6) || potted(balls, 0)) return fail(balls);
      if (Math.abs(shot.a) < 0.25) return { done: false, msg: 'Bi vào lỗ nhưng bạn chưa dùng Áp-phê. Hãy lệch điểm chạm sang trái hoặc phải.' };
      const hit = log.some((e) => e.type === 'cushion' && e.id === 0);
      return hit ? ok('Áp-phê tốt! Bi cái chạm băng và đổi góc.') : { done: false, msg: 'Bi cái chưa chạm băng sau khi ăn bi. Thử lại với lực mạnh hơn.' };
    } },
  { id: '3.2', level: 3, title: 'Giải bi bị che khuất',
    goal: 'Bi số 2 che trước bi cái. Chạm bi số 7 trước, không chạm bi số 2 (nhảy bi hoặc đi băng).',
    tip: 'Nâng đuôi cơ từ 35° trở lên, đánh mạnh để nhảy bi qua bi cản; hoặc đánh một băng để vòng qua.',
    setup: (b) => { place(b[0], -0.7, 0.2); place(b[2], -0.5, 0.2); place(b[7], 0.3, 0.2); },
    check: ({ log, balls }) => {
      const first = log.find((e) => e.type === 'first');
      if (!first) return { done: false, msg: 'Bi cái không chạm bi nào. Thử lại.' };
      if (first.ball === 7 && !potted(balls, 0)) return ok('Giải bi thành công! Bạn đã vượt qua bi cản.');
      return { done: false, msg: 'Bi cái chạm bi số 2 trước. Nâng đuôi cơ lên ≥ 35° và đánh mạnh, hoặc đi băng.' };
    } },
  { id: 'free', level: 4, title: 'Tập tự do', free: true,
    goal: 'Tập tự do với đủ 15 bi. Không có mục tiêu bắt buộc.',
    tip: 'Dùng "Đặt lại bi" để kéo bất kỳ viên bi nào tới vị trí mới.',
    setup: (b) => { const r = rackBalls(); r.forEach((s, i) => Object.assign(b[i], s)); place(b[0], -0.6, 0); },
    check: () => ({ done: false, msg: '' }) },
];

function ok(msg) { return { done: true, msg }; }
function fail(balls) {
  if (balls[0].state === 'pocketed') return { done: false, msg: 'Bi cái rơi xuống lỗ. Hãy thử lại với lực nhẹ hơn.' };
  return { done: false, msg: 'Chưa đạt mục tiêu. Hãy điều chỉnh góc đánh và lực rồi thử lại.' };
}

export const LEVEL_NAMES = { 1: 'Cấp 1 – Cơ bản', 2: 'Cấp 2 – Trung cấp', 3: 'Cấp 3 – Nâng cao', 4: 'Tập Tự Do' };

export function setupDrill(balls, drill) {
  balls.forEach((b) => { b.state = 'off'; Object.assign(b, { vx: 0, vy: 0, vz: 0, wx: 0, wy: 0, wz: 0, y: R }); });
  drill.setup(balls);
}
