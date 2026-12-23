# MUVIE Multiverse — nền tảng kịch bản

Một ứng dụng Next.js gom các kịch bản của Muvie vào một chỗ:

| Kịch bản | Thư mục giao diện | Engine luật chơi |
|---|---|---|
| Mười Năm Tựa Một Bó Hoa | `app/_games/bouquet` | `lib/scenarios/bouquet` |
| Gánh hát ô hợp | `public/g/ganhhatohop` + `lib/scenarios/ganhhatohop/pages` | `lib/scenarios/ganhhatohop` |
| Mối Tình Thiên Niên Kỷ | `app/_games/moitinh` | `lib/scenarios/moitinh` |

## Luồng sử dụng

**DM (người dẫn chuyện)**
1. Đăng nhập tại `/dm/login`. Quản trị viên cấp tài khoản, không có trang tự đăng ký.
2. Ở **Bàn của DM** (`/dm`), chọn kịch bản rồi bấm **Mở phòng mới** để nhận mã phòng 8 số.
3. Ở **Trang quản lý phòng** (`/dm/rooms/<mã>`), gửi link, QR hoặc mã cho người chơi. Từ đây DM theo dõi ai đang online, **Giải phóng** hoặc **Gỡ** vai, và mở **Bảng dẫn truyện** của kịch bản.
4. Bấm **Kết thúc** khi chơi xong. Phòng được lưu ở tab *Đã lưu / kết thúc* để xem lại, cho đến khi DM bấm **Xóa**.

**Người chơi**: mở `/join/<mã>` (hoặc nhập mã ở trang chủ), chọn nhân vật, nhập tên rồi vào chơi.

**Bị văng ra**
- Người chơi: mở lại link hoặc trang chủ rồi bấm *Vào lại phòng đang chơi*. Máy vẫn nhớ token của mình.
- Người chơi đổi máy: chọn lại đúng nhân vật cũ. Nếu máy cũ đã offline (quá 45 giây), máy mới vào được ngay. Nếu máy cũ vẫn online, DM bấm **Giải phóng**. Tiến độ chơi được giữ nguyên.
- DM: phiên đăng nhập Supabase tự làm mới. Hết phiên thì app đưa DM về `/dm/login` rồi quay lại đúng trang đang mở.

## Cài đặt

```bash
npm install
cp .env.example .env.local   # điền khóa Supabase (Project Settings → API)
```

### 1. Tạo bảng trên Supabase

Mở **Supabase → SQL Editor**, dán toàn bộ [supabase/migrations/0001_platform.sql](supabase/migrations/0001_platform.sql) rồi bấm **Run**.

Database đã có sẵn từ trước? Chỉ cần chạy các file sau 0001 (ví dụ [0002_rename_moitinh.sql](supabase/migrations/0002_rename_moitinh.sql): đổi tên kịch bản Mối Tình Thiên Niên Kỷ), các file này không xóa dữ liệu.

> File này **xóa bảng và hàm của 3 app cũ** (`game_rooms`, `rooms`, `room_players`…), sau đó tạo schema mới. Nếu chạy lại, nó cũng **xóa toàn bộ phòng và profile DM** để dựng lại từ đầu.

Các bảng được tạo:

| Bảng | Nội dung | Trình duyệt đọc được? |
|---|---|---|
| `profiles` | tài khoản DM (`role` = `dm` hoặc `admin`, `active`) | chỉ profile của chính mình |
| `scenarios` | danh mục kịch bản | có |
| `rooms` | phòng: `state` JSONB của engine, `version`, `status` (lobby, playing, ended) | không, chỉ qua API |
| `room_seats` | vai đã nhận: tên, sha256 của token thiết bị, `last_seen` | không, chỉ qua API |
| `room_signals` | tín hiệu "phòng vừa đổi" (chỉ chứa version) cho Realtime | có |

### 2. Tắt tự đăng ký

Vào **Authentication → Sign In / Providers**, tắt *Allow new users to sign up*. Giữ bật đăng nhập Email.

### 3. Tạo tài khoản DM

```bash
npm run create-dm -- dm@example.com "mat-khau-manh" "Tên DM"            # DM thường
npm run create-dm -- admin@example.com "mat-khau-manh" "Quản trị" --admin # thấy mọi phòng
npm run create-dm -- dm@example.com --disable                             # khóa quyền DM
```

Chạy lại lệnh với cùng email sẽ đặt lại mật khẩu cho tài khoản đó.

### 4. Chạy

```bash
npm run dev        # http://localhost:3000
npm test           # kiểm thử luật chơi và dịch vụ phòng (không cần mạng)
npm run test:sql   # chạy migration trên Postgres giả lập (PGlite)
npm run build
```

## Deploy (Vercel)

1. Khai báo 4 biến môi trường trong `.env.example`. `SUPABASE_SERVICE_ROLE_KEY` **tuyệt đối không** được có tiền tố `NEXT_PUBLIC_`.
2. Ở **Supabase → Authentication → URL Configuration**, đặt *Site URL* là domain của bạn.

## Kiến trúc

```
Trình duyệt ──fetch──▶ /api/rooms/...  ──service role──▶ Postgres (rooms, room_seats)
     ▲                                                     │ trigger
     └──── Realtime: room_signals (chỉ version) ◀──────────┘
```

- **Engine kịch bản** (`lib/scenarios/<id>/engine.ts`) cài đặt interface `ScenarioEngine`: `createState`, `join`, `view` (lọc dữ liệu theo người xem), `act`, `status`, `end`. Engine không biết gì về cơ sở dữ liệu.
- **Dịch vụ phòng** (`lib/server/rooms.ts`) xác thực người gọi (cookie DM hoặc `Bearer <token người chơi>`), chạy engine, rồi ghi bằng hàm SQL `commit_room` với khóa lạc quan (version). Khi có xung đột, dịch vụ tự thử lại.
- **Client** (`lib/client/useRoom.ts`) tải view, nghe `room_signals` để tải lại khi phòng đổi, gửi nhịp tim mỗi 20 giây (cũng là cách tính online), và dùng `?since=<version>` để không tải lại khi phòng chưa đổi.
- Mỗi kịch bản có **root layout riêng** (route group `(bouquet)`, `(moitinh)`), nên CSS của các game không lẫn vào nhau. Gánh hát ô hợp dùng HTML tĩnh; route handler chèn `window.MUVIE` và `<base href>` vào trang.

### Thêm kịch bản mới

1. Viết engine trong `lib/scenarios/<id>/engine.ts` và đăng ký nó ở `lib/scenarios/registry.ts`.
2. Thêm một dòng vào bảng `scenarios` (insert trong SQL Editor).
3. Tạo giao diện ở `app/(<id>)/g/<id>/[code]/[as]/page.tsx`. Dùng `useGameSession` để lấy phiên và `useRoom` để đồng bộ (`act(name, args)` gửi thao tác).
4. Các thao tác `room.release`, `room.remove`, `room.end` do nền tảng xử lý, engine không cần cài.
