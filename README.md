# Pocket Clash 3D — Bida Lỗ 3D (8-Ball Pool) Tiếng Việt

Trò chơi bida lỗ 3D chạy trực tiếp trên trình duyệt (Three.js + ES Modules, không cần build).

## Chơi trực tiếp trên GitHub Pages

🎱 **[Chơi ngay tại https://buingoctai.github.io/pocket-clash-3d/](https://buingoctai.github.io/pocket-clash-3d/)**

Truy cập trực tiếp trên trình duyệt (không cần cài đặt hay đăng nhập).

## Chạy cục bộ
```bash
python3 -m http.server 8000   # hoặc: npx serve .
# mở http://localhost:8000
```
Cần Internet để nạp Three.js (jsDelivr) và font (Google Fonts).

## Tính năng
- Sảnh chờ 3D, **Phòng Luyện Tập** (3 cấp độ + Tập tự do, Hoàn tác, Đặt lại bi) và **Phòng Thi Đấu**:
  - **Đấu với AI** (Dễ / Trung bình / Khó)
  - **2 Người (Offline)**: chơi chung 1 máy tính không cần mạng, tùy chỉnh tên Tiếng Việt (lưu nhớ `localStorage`, đổi lượt phá, chống trùng tên), HUD phân biệt `P1`/`P2` + pill `ĐANG ĐÁNH` và luân phiên phá bi khi đấu lại
  - **Online qua mã phòng 6 số** (MQTT 5.0 WSS, tùy chọn luật Đường ngắm, Chat & Emoji)
- Luật 8 bi quốc tế: phá bi, mở bàn, Bi Trơn/Bi Sọc, bắt lỗi, Ball in Hand, thắng/thua bi số 8.
- Vật lý tự viết (`src/physics.js`): va chạm bi-bi/bi-băng, ma sát trượt/lăn, Cule, Trô bi, Áp-phê, Massé, Nhảy bi.
- 4 góc nhìn (POV / Trên cao / Tự do / Action Cam), âm thanh Web Audio procedural.

## Điều khiển
Kéo chuột/`A` `D` ngắm (Shift = mịn) · thanh Lực kéo xuống rồi thả, hoặc giữ/thả `Space` · `Esc` hủy · `W`/`S` nâng cơ · `R` về tâm · `C`/`1-4` camera · `Ctrl+Z` hoàn tác (luyện tập).

## Kiểm thử logic (Node)
- `node tools/t3.mjs` (AI vs AI)
- `node tools/t4.mjs` (kiểm thử kỹ thuật Cule/Trô/Nhảy)
- `node tools/t5.mjs` (bài tập giải được)
- `node tools/t6.mjs --offline` (Online room & MQTT mock integration)
- `node tools/t7.mjs` (2 Người Offline: tên người chơi, luân phiên lượt, an toàn XSS)
