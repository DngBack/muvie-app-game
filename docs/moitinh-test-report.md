# Báo cáo kiểm thử: Mối Tình Thiên Niên Kỷ

- **Môi trường:** https://muvie-app-game.vercel.app (Vercel `sin1`, Supabase thật)
- **Ngày test:** 2026-12-23
- **Cách chạy:** `E2E_BASE=https://muvie-app-game.vercel.app npm run test:moitinh`
- **Mã test:** [tests/e2e/moitinh.mjs](../tests/e2e/moitinh.mjs)
- Dữ liệu test dùng tài khoản DM và phòng tạm, xóa sau khi chạy (xem mục "Việc còn lại").

## 1. Tổng kết

| Bộ test | Kết quả |
|---|---|
| API / HTTP / Supabase (`moitinh.mjs`) | **103/103 đạt**, 6 ghi chú rủi ro |
| Giao diện thật (Chrome headless, điện thoại ảo 390×844 và desktop) | **42/44 đạt**: 1 lỗi do test giả định sai, 1 lỗi thật (mục 2.1) |

Hiệu năng đo được trên bản deploy:

| Chỉ số | Giá trị |
|---|---|
| `GET view` | p50 ≈ 250ms, p95 ≈ 600ms |
| Realtime (DM đổi phòng → client nhận tín hiệu) | ≈ 0,3–1,5 giây |
| Đổi màn hình người chơi sau thao tác DM (UI) | ≈ 0,3–1,1 giây |
| 6 người lưu tiến độ ~2 giây/lần (nhịp thực tế) | 0 lỗi, p50 307ms |

## 2. Phát hiện cần xử lý

### 2.1 Lỗi hydration React #418 ở trang `/dm` (Bàn của DM): mức trung bình thấp — ĐÃ SỬA
- **Hiện tượng:** console báo `Minified React error #418` khi mở `/dm`. Trang vẫn dùng được vì React tự render lại phía client.
- **Nghi nguyên nhân (chưa xác nhận):** `fmtTime` ở `app/(site)/dm/Dashboard.tsx:16` gọi `toLocaleString("vi-VN")` ở cả server (UTC) lẫn trình duyệt (múi giờ người dùng), nên chuỗi giờ khác nhau.
- **Gợi ý sửa:** thêm `timeZone: "Asia/Ho_Chi_Minh"` vào `toLocaleString`, hoặc chỉ định dạng giờ sau khi component mount.
- **Phạm vi:** chỉ thấy ở `/dm`. Màn người chơi và bảng điều khiển game của DM không có lỗi JS.

### 2.2 `closed_at` sai định dạng làm server trả 500: thấp — ĐÃ SỬA
- `update_room` với `closed_at: "not-a-date"` làm `new Date(...).toISOString()` ném `RangeError`, kết quả là HTTP 500 thay vì 400.
- Chỉ DM gửi được. Phòng không bị hỏng sau đó.
- **Gợi ý sửa:** kiểm tra `Number.isNaN(Date.parse(...))` rồi `fail(..., 400)` ở `lib/scenarios/moitinh/engine.ts`.

### 2.3 `save_progress` tin cờ do client gửi: trung bình (gian lận) — ĐÃ SỬA
- Người chơi có thể tự gửi `{gate_done: true, name_ok: true, i1_done: true, ...}` mà không qua `check`. Đáp án được chấm ở server nhưng kết quả không được ràng buộc.
- Server hiện chỉ lọc kiểu và độ dài khóa, không lọc theo danh sách khóa hợp lệ.
- **Đã sửa:** `check` đúng thì **server tự ghi** cờ (`name_ok`, `l2_ok`, `sec_1..4`, `head_ok`, `weapon_ok`). `save_progress` bỏ các khóa đó và `reset_at`; chỉ nhận khóa `i*_line/_read/_done/_attempts` khi giai đoạn đã mở, và `i2_done`/`i4_done`/`i5_done` chỉ khi các cờ cổng tương ứng đã có. DM vẫn đặt được mọi cờ qua `set_progress` (nút "mở khóa").
- Người chơi chỉ chấm được đáp án của nhân vật mình (l1/l2/sec) và chỉ khi giai đoạn tương ứng đã mở, nên không dò trước được đáp án của người khác hay của giai đoạn sau.

### 2.4 `check` không giới hạn tần suất, và một số từ khóa quá dễ trúng: trung bình thấp — ĐÃ SỬA phần tần suất, từ khóa để chủ nội dung quyết định
- 40 lần đoán liên tiếp không có lần nào bị 429, nên người chơi có thể dò đáp án hàng loạt.
- Từ khóa dễ trúng:
  - Nhân vật 5, câu 4: từ khóa `bi` khớp mọi câu có từ "bi".
  - Nhân vật 2, câu 4: các từ `mất`, `chết`... khớp câu vô nghĩa như "không biết, đừng hỏi tôi, chết thật".
- **Đã sửa (tần suất):** mỗi thiết bị tối đa 15 lần `check` mỗi 60 giây, quá thì trả `429 RATE_LIMITED`; DM không bị giới hạn. Bộ đếm nằm trong bộ nhớ từng instance Vercel nên chỉ là rào chặn dò tự động, không tuyệt đối.
- **Chưa đổi (quyết định nội dung):** các từ khóa ngắn trong `lib/scenarios/moitinh/answers.ts` (`bi`, `chết`, `mất`...). Sửa có thể làm câu trả lời đúng của người chơi bị chấm sai nên để người viết kịch bản quyết định (có thể dùng tiền tố `$bi` = từ cuối phải là "bi").

### 2.5 Ghi dồn dập vào một phòng: thấp (chỉ khi cực đoan)

| Yêu cầu đồng thời vào 1 phòng | Lỗi | p50 | max |
|---|---|---|---|
| 6 | 0 | 0,8s | 1,3s |
| 12 | 0 | 1,0s | 1,9s |
| 24 | 0 | 2,2s | 3,7s |
| 36 | 0 | 2,6s | 4,6s |
| 60 | 3 (`409 BUSY`) | 5,8s | 9,1s |

Số liệu trên đo ở bản deploy khi đó (đã có hàng đợi ghi theo phòng của nhánh `test/stress-perf`; nhánh `main` chưa có). Hàng đợi này chỉ có tác dụng trong cùng một instance Vercel. Khi nhiều instance cùng ghi một phòng, hệ thống dựa vào khóa lạc quan và thử lại 20 lần. Ở nhịp chơi thực tế thì không có vấn đề.

### 2.6 Quan sát khác
- `PlayerApp.tsx` coi phòng quá 16 giờ (`STALE_MS`) là "đã kết thúc" ở phía người chơi. Hợp lý cho một buổi chơi 4–5 giờ, nhưng nên biết giới hạn này.
- Tên người chơi chứa HTML được lưu nguyên văn. Việc này an toàn nếu giao diện luôn escape khi hiển thị. Ở các màn đã test thì không có script nào chạy.
- Tab "Lượt chơi" của DM hiển thị biệt danh nhân vật. Tôi chưa xác nhận được tab này có hiện tên thật người chơi hay không.

## 3. Những gì đã được xác nhận là đúng

**Nhận vai và phòng**
- Khi khảo sát (trước thay đổi luồng): người thứ 6 vào thì chat tự mở. **Nay đã đổi:** đủ 6 người vẫn ở `lobby`, người chơi ở màn "Đang tải game…", chỉ khi DM bấm Mở "Phòng chat" thì chat mở và phòng sang `playing`. 6 người vào cùng lúc không mất ai.
- Tên rỗng, tên dài hơn 40 ký tự, ghế `0`, `7`, `__proto__`, rỗng đều bị từ chối. Body JSON hỏng trả 400, body quá lớn trả 413.
- 10 máy giành 1 vai thì đúng 1 máy thắng, 9 máy nhận 409.
- Vào lại cùng máy giữ nguyên token và không tăng version.
- Một máy không giữ được 2 vai trong cùng phòng.
- Sau 47 giây không hoạt động, máy mới tiếp quản vai và token cũ bị 401.
- DM giải phóng vai thì token cũ nhận `SEAT_LOST`, người mới vào giữ nguyên tiến độ.
- Người chơi không dùng được `room.release`, `room.remove`, `room.end` (403). Mối Tình không cho gỡ vai.

**Chấm đáp án:** 31 trường hợp đều đúng.
- Bỏ dấu, không phân biệt hoa/thường, bỏ dấu câu.
- Tiền tố `$Hồ`: từ cuối phải khớp.
- `slot` bẩn (`__proto__`, `1.5`, NaN), `kind` lạ hoặc `constructor` trả 400.
- Chuỗi 1 triệu ký tự và chuỗi ReDoS xử lý trong dưới 3 giây.
- `check` không ghi phòng (version không đổi).
- Người lạ, token phòng khác và DM khác đều bị chặn.
- View không chứa đáp án.

**Riêng tư dữ liệu:** người chơi chỉ thấy tiến độ của mình. View và thông tin công khai không lộ token hay hash.

**DM điều khiển phòng**
- `stage` được lọc về 8 khóa và ép kiểu boolean.
- `ending` chỉ nhận `off`, `continue` hoặc `null`.
- `script_step` giới hạn 0–1000.
- Tên phòng cắt còn 80 ký tự.
- Đóng phòng thì người chơi không lưu được tiến độ nhưng vẫn xem được. Mở lại phòng thì lưu được lại.
- DM khác nhận 403, người chưa đăng nhập nhận 401.

**Bảo mật Supabase:** khóa anon và DM đã đăng nhập đều không đọc hay ghi được `rooms`, `room_seats`, `profiles`. Anon không gọi được `commit_room`. Tín hiệu Realtime chỉ chứa `room_id`, `version`, `updated_at`.

**Giao diện thật (Chrome)**
- Luồng `/join` → chọn vai → màn chờ → phòng chat.
- Bộ đếm "đã vào: n/6" tự cập nhật.
- Tải lại trang vẫn giữ phiên.
- Mở nhật ký, nhập sai thì hiện "Mật khẩu sai." và ghi `name_attempts`. Nhập `ma tieu quan` thì đúng và server ghi `name_ok`.
- DM mở giao diện 1 thì màn người chơi đổi theo.
- DM giải phóng vai thì người chơi về `?lost=1` kèm thông báo. Chọn lại vai thì ô tên được điền sẵn.
- Màn kết cục và "Lượt chơi đã kết thúc" hiển thị đúng.
- Bảng DM (4 tab), trang quản lý phòng và Bàn của DM đều tải được.

## 4. Việc còn lại
- **Tài khoản tạm còn sót:** `mt-b-8417b8@muvie.test`. Nó là tài khoản auth không có hàng `profiles` (nên không có quyền DM), sinh ra khi một lần tạo user bị rớt mạng. DB hiện không còn phòng nào. Cần xóa thủ công trong Supabase → Authentication → Users. `dm@muvie.test` là tài khoản có từ trước, không thuộc đợt test này.
- **Lỗi mạng khi chạy test:** có 3 lần `ECONNRESET` từ máy chạy test tới Supabase/Vercel. Không phải lỗi của app. `moitinh.mjs` chưa có retry khi tạo user, nên có thể thêm.
- **Chưa test:** các giao diện 2–6 và Chương cuối ở phía người chơi, âm thanh/`AudioEngine` của DM, bảng kịch bản và tra cứu của DM (chỉ mở tab, chưa thao tác), tải trọng nhiều phòng Mối Tình cùng lúc quá mức đã thử.
