# ♠ Royal Casino — Poker • Blackjack • Tiến Lên 13 Lá

Game bài casino chạy trực tiếp trên trình duyệt (HTML5 / CSS3 / Vanilla JS), không cần cài Node.js hay build step. Sẵn sàng test offline và deploy miễn phí lên GitHub Pages.

## 🎮 Các Chế Độ Game

1. **Texas Hold'em Poker**
   - 2 lá tẩy + 5 lá chung (Pre-Flop → Flop → Turn → River → Showdown).
   - Đầy đủ hành động: **Fold**, **Check / Call**, **Bet / Raise** (thanh trượt + preset Min / 1/2 Pot / Pot / All-In).
   - Tự động chia **Side Pot** khi có người All-In, nhận diện tay bài từ Mậu thầu tới Sảnh rồng (Royal Flush).
   - Chọn số người chơi: 2, 4, hoặc 6 người.

2. **American Blackjack (Luật Mỹ)**
   - Hộp bài 6 bộ (Shoe), tự động xào lại khi còn dưới 60 lá.
   - Đầy đủ luật Mỹ: **Hit**, **Stand**, **Double Down**, **Split** (tách tụ bài đôi, chơi tuần tự), **Insurance** (bảo hiểm khi nhà cái ngửa Át), **Surrender** (bỏ cuộc nhận lại 50% cược).
   - Blackjack trả **3:2**, Dealer dừng ở mọi 17 điểm.

3. **Tiến Lên Miền Nam (13 Lá Việt Nam)**
   - 4 người chơi, ván đầu tiên người giữ `3♠` đi trước.
   - Đầy đủ bộ bài: Rác, Đôi, Sám cô, Sảnh (không chứa Heo), **3 Đôi thông**, **4 Đôi thông**, **Tứ quý** (chặt heo / đôi heo / chặt hàng).
   - Tự động phát hiện **Tới trắng** (Tứ quý heo, Sảnh rồng 3→A, 6 đôi).
   - Tính chip thưởng/phạt theo số lá còn lại + phạt thối Heo.

## 🪙 Hệ Thống Chip Đa Màu Sắc

| Mệnh giá | Màu sắc |
| --- | --- |
| `10` | Trắng |
| `25` | Đỏ |
| `50` | Xanh dương |
| `100` | Xanh lá |
| `500` | Đen (viền vàng) |
| `1,000` | Tím |
| `5,000` | Vàng |

Số chip được tự động lưu vào `localStorage` của trình duyệt. Khi số chip xuống dưới `2,000`, nút **+5,000 Chip** sẽ hiện ở thanh trên cùng.

## 🌐 Offline & Online Multiplayer

- **Offline (vs AI)**: Chơi ngay không cần mạng với các bot AI có logic đặt cược / đánh bài.
- **Online Multiplayer**: Dùng WebRTC (qua thư viện PeerJS CDN).
  - **Tạo phòng**: Sinh mã phòng 6 ký tự ngẫu nhiên, chủ phòng có thể tùy chọn thêm Bot AI vào ghế trống.
  - **Vào phòng**: Nhập mã 6 ký tự của chủ phòng để tham gia.

## 💰 Chọn Bàn (Mức Cược)

- **Bàn Tập Sự (Low)**: Poker 10/20 • Blackjack 10–500 • Tiến Lên 25/lá
- **Bàn Phổ Thông (Medium)**: Poker 50/100 • Blackjack 50–2,500 • Tiến Lên 100/lá
- **Bàn Cao Thủ (High)**: Poker 250/500 • Blackjack 250–10,000 • Tiến Lên 500/lá
- **Bàn VIP (High Roller)**: Poker 1,000/2,000 • Blackjack 1,000–50,000 • Tiến Lên 2,000/lá

## 🚀 Cách Chạy & Test Local

Mở trực tiếp file `index.html` bằng trình duyệt bất kỳ (Chrome, Edge, Firefox, Safari).

## 📦 Đưa Lên GitHub Pages (Sau Khi Test Xong)

1. Push toàn bộ thư mục này lên repository GitHub.
2. Vào **Settings → Pages → Build and deployment**.
3. Chọn Branch `main` / `/ (root)` và nhấn **Save**.
