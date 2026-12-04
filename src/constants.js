// Thông số bàn bida 9-foot (đơn vị: mét), tỉ lệ mặt chơi 2:1
export const R = 0.028575;            // bán kính bi
export const HL = 1.27;               // nửa chiều dài mặt chơi
export const HW = 0.635;              // nửa chiều rộng mặt chơi
export const G = 9.81;
export const MAX_SPEED = 7.2;         // tốc độ bi cái ở lực 100% (m/s)
export const MAX_ELEV = 65;           // độ nâng đuôi cơ tối đa (độ)
export const HIT_LIMIT = 0.62;        // bán kính vùng chạm an toàn (so với R)
export const HEAD_X = -0.635;         // vạch đầu bàn
export const FOOT = { x: 0.635, z: 0 };

export const POCKETS = [
  { x: -HL, z: -HW, type: 'corner', capture: 0.072, mouth: 0.115 },
  { x: 0,   z: -HW, type: 'side',   capture: 0.060, mouth: 0.092 },
  { x: HL,  z: -HW, type: 'corner', capture: 0.072, mouth: 0.115 },
  { x: -HL, z: HW,  type: 'corner', capture: 0.072, mouth: 0.115 },
  { x: 0,   z: HW,  type: 'side',   capture: 0.060, mouth: 0.092 },
  { x: HL,  z: HW,  type: 'corner', capture: 0.072, mouth: 0.115 },
];

// Màu bi theo chuẩn BCA
export const BALL_COLORS = {
  1: '#F2C500', 2: '#0B3D91', 3: '#C8102E', 4: '#4B2E83',
  5: '#F26B21', 6: '#0B7A3B', 7: '#7A1F2B', 8: '#111111',
};
export const colorOf = (id) => BALL_COLORS[id <= 8 ? id : id - 8];
export const groupOf = (id) => (id === 0 ? 'cue' : id === 8 ? 'eight' : id < 8 ? 'solid' : 'stripe');
export const GROUP_NAME = { solid: 'Bi Trơn', stripe: 'Bi Sọc' };
