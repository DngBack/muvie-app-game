-- =====================================================================
-- Muvie App Game — schema nền tảng (chạy một lần trong Supabase → SQL Editor)
--
-- 1. Dọn schema của 3 app cũ (muvie-bouquet, muvie-ganhhatohop, muvie-moitinh).
-- 2. Tạo schema chung:
--      profiles      tài khoản DM (gắn với auth.users; admin tạo, không tự đăng ký)
--      scenarios     danh mục kịch bản
--      rooms         phòng chơi: state JSONB của engine kịch bản + version (khóa lạc quan)
--      room_seats    vai đã có người nhận: tên người chơi, hash token thiết bị, lần hoạt động cuối
--      room_signals  tín hiệu "phòng vừa đổi" để client nghe Realtime (không chứa dữ liệu game)
--
-- Mô hình bảo mật: trình duyệt chỉ đọc được scenarios, room_signals và profile của chính mình.
-- Mọi dữ liệu phòng đi qua API server (service role). Chạy lại file này sẽ XÓA toàn bộ phòng.
-- =====================================================================

-- ---------------------------------------------------------------------
-- 1. Dọn schema cũ
-- ---------------------------------------------------------------------
do $$
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    perform cron.unschedule(jobid) from cron.job
     where jobname in ('muvie-expired-room-cleanup');
  end if;
end $$;

drop policy if exists "room members can receive their room broadcasts" on realtime.messages;
drop policy if exists "clients cannot publish room broadcasts" on realtime.messages;
drop policy if exists "room members can publish presence" on realtime.messages;

drop function if exists public.create_room(text) cascade;
drop function if exists public.dm_update_room(uuid, uuid, jsonb) cascade;
drop function if exists public.dm_seat(uuid, uuid, int, text, jsonb) cascade;
drop function if exists public.dm_delete_room(uuid, uuid) cascade;
drop function if exists public.join_room(text, int) cascade;
drop function if exists public.save_progress(uuid, int, uuid, jsonb) cascade;
drop function if exists public._dm_ok(uuid, uuid) cascade;
drop function if exists public.create_game_room(text, jsonb) cascade;
drop function if exists public.mutate_game_room(text, jsonb) cascade;
drop function if exists public.current_room_code() cascade;
drop function if exists public.purge_expired_game_rooms() cascade;
drop function if exists public.touch_game_room(text, text) cascade;

drop table if exists public.game_rooms, public.room_players, public.room_secrets, public.seat_keys,
  public.assets, public.dm_accounts cascade;

-- Schema mới (cho phép chạy lại file)
drop table if exists public.room_signals, public.room_seats, public.rooms, public.scenarios, public.profiles cascade;
drop function if exists public.commit_room(uuid, integer, jsonb, text, jsonb) cascade;
drop function if exists public.signal_room() cascade;
drop function if exists public.is_dm() cascade;

-- ---------------------------------------------------------------------
-- 2. Bảng
-- ---------------------------------------------------------------------
create table public.profiles (
  id            uuid primary key references auth.users (id) on delete cascade,
  display_name  text not null default '' check (char_length(display_name) <= 60),
  role          text not null default 'dm' check (role in ('dm', 'admin')),
  active        boolean not null default true,
  created_at    timestamptz not null default now()
);
comment on table public.profiles is 'Tài khoản DM. Chỉ user có hàng active ở đây mới được tạo/điều khiển phòng.';

create table public.scenarios (
  id                text primary key check (id ~ '^[a-z0-9-]{2,40}$'),
  title             text not null,
  tagline           text,
  synopsis          text,
  genre             text not null default 'Khác',
  players_label     text,
  players           integer not null check (players between 1 and 20),
  duration_label    text,
  difficulty        numeric(2, 1) check (difficulty between 0 and 5),
  poster_url        text,
  sort              integer not null default 0,
  active            boolean not null default true,
  created_at        timestamptz not null default now()
);
comment on table public.scenarios is 'Danh mục kịch bản. id phải trùng với engine trong mã nguồn (lib/scenarios).';

create table public.rooms (
  id           uuid primary key default gen_random_uuid(),
  code         text not null unique check (code ~ '^[0-9]{8}$'),
  scenario_id  text not null references public.scenarios (id),
  dm_id        uuid not null references public.profiles (id) on delete cascade,
  title        text check (char_length(title) <= 80),
  status       text not null default 'lobby' check (status in ('lobby', 'playing', 'ended')),
  state        jsonb not null default '{}'::jsonb,
  version      integer not null default 0,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now(),
  ended_at     timestamptz
);
create index rooms_dm_created_idx on public.rooms (dm_id, created_at desc);
comment on table public.rooms is 'Phòng chơi. state là dữ liệu của engine kịch bản; chỉ server (service role) đọc/ghi.';

create table public.room_seats (
  room_id      uuid not null references public.rooms (id) on delete cascade,
  seat         text not null check (char_length(seat) between 1 and 40),
  player_name  text not null check (char_length(player_name) between 1 and 40),
  token_hash   text check (token_hash ~ '^[0-9a-f]{64}$'),
  joined_at    timestamptz not null default now(),
  last_seen    timestamptz,
  primary key (room_id, seat)
);
create unique index room_seats_token_idx on public.room_seats (token_hash) where token_hash is not null;
comment on table public.room_seats is 'Vai đã có người nhận. token_hash = sha256(token thiết bị); null = DM đã giải phóng thiết bị.';

create table public.room_signals (
  room_id     uuid primary key references public.rooms (id) on delete cascade,
  version     integer not null,
  updated_at  timestamptz not null default now()
);
comment on table public.room_signals is 'Chỉ chứa số phiên bản của phòng, để client nghe Realtime rồi tự tải lại qua API.';

-- ---------------------------------------------------------------------
-- 3. Tín hiệu Realtime: mỗi khi version của phòng đổi
-- ---------------------------------------------------------------------
create function public.signal_room()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  insert into public.room_signals (room_id, version, updated_at)
  values (new.id, new.version, now())
  on conflict (room_id) do update set version = excluded.version, updated_at = excluded.updated_at;
  return new;
end;
$$;

create trigger rooms_signal
after insert or update of version on public.rooms
for each row execute function public.signal_room();

-- ---------------------------------------------------------------------
-- 4. Ghi phòng theo giao dịch: state mới + (tuỳ chọn) thao tác trên ghế.
--    Trả về version mới, hoặc null nếu version đã đổi (client server thử lại).
--    p_seat: {"op":"claim","seat":..,"name":..,"token_hash":..}
--          | {"op":"release","seat":..} | {"op":"remove","seat":..}
-- ---------------------------------------------------------------------
create function public.commit_room(p_room uuid, p_expected integer, p_state jsonb, p_status text, p_seat jsonb)
returns integer language plpgsql security definer set search_path = public as $$
declare
  v_version integer;
  v_op text := p_seat ->> 'op';
begin
  update public.rooms
     set state = p_state,
         version = version + 1,
         status = coalesce(p_status, status),
         updated_at = now(),
         ended_at = case
           when coalesce(p_status, status) = 'ended' then coalesce(ended_at, now())
           else null end
   where id = p_room and version = p_expected
  returning version into v_version;

  if v_version is null then
    return null;
  end if;

  if v_op = 'claim' then
    insert into public.room_seats (room_id, seat, player_name, token_hash, joined_at, last_seen)
    values (p_room, p_seat ->> 'seat', p_seat ->> 'name', p_seat ->> 'token_hash', now(), now())
    on conflict (room_id, seat) do update
      set player_name = excluded.player_name,
          token_hash = excluded.token_hash,
          last_seen = now();
  elsif v_op = 'release' then
    update public.room_seats set token_hash = null, last_seen = null
     where room_id = p_room and seat = p_seat ->> 'seat';
  elsif v_op = 'remove' then
    delete from public.room_seats where room_id = p_room and seat = p_seat ->> 'seat';
  elsif v_op is not null then
    raise exception 'invalid seat op %', v_op;
  end if;

  return v_version;
end;
$$;

-- ---------------------------------------------------------------------
-- 5. Bảo mật: RLS bật cho mọi bảng; chỉ mở những gì trình duyệt cần
-- ---------------------------------------------------------------------
alter table public.profiles     enable row level security;
alter table public.scenarios    enable row level security;
alter table public.rooms        enable row level security;
alter table public.room_seats   enable row level security;
alter table public.room_signals enable row level security;

create policy profiles_self_read on public.profiles
  for select to authenticated using (id = auth.uid());

create policy scenarios_public_read on public.scenarios
  for select to anon, authenticated using (active);

-- room_signals chỉ có room_id (uuid khó đoán) + số version: an toàn để đọc công khai.
create policy room_signals_public_read on public.room_signals
  for select to anon, authenticated using (true);

-- rooms, room_seats: không có policy → trình duyệt không đọc/ghi được.

revoke all on function public.commit_room(uuid, integer, jsonb, text, jsonb) from public, anon, authenticated;
grant execute on function public.commit_room(uuid, integer, jsonb, text, jsonb) to service_role;
revoke all on function public.signal_room() from public, anon, authenticated;

grant select on public.scenarios, public.room_signals to anon, authenticated;
grant select on public.profiles to authenticated;
grant all on public.profiles, public.scenarios, public.rooms, public.room_seats, public.room_signals to service_role;

-- Realtime cho room_signals
do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    alter publication supabase_realtime add table public.room_signals;
  end if;
end $$;

-- ---------------------------------------------------------------------
-- 6. Dữ liệu kịch bản
-- ---------------------------------------------------------------------
insert into public.scenarios (id, title, tagline, synopsis, genre, players_label, players, duration_label, difficulty, poster_url, sort) values
('bouquet', 'Mười Năm Tựa Một Bó Hoa', 'Có những cuộc gặp gỡ trở thành một đời.',
 'Năm 18 tuổi, em nhận bó hoa anh trao, mang theo niềm tin về một lời thề mãi mãi. Rồi ba năm, năm năm, bảy năm trôi qua — giữa những lần gặp gỡ, con người có thể trưởng thành và đổi thay đến nhường nào.',
 'Cảm xúc', '6 người (3 nam 3 nữ)', 6, '5h', 1.5, '/posters/bouquet.jpg', 10),
('ganhhatohop', 'Gánh Hát Ô Hợp', 'Một đoàn phim, sáu diễn viên, một giấc mơ Cannes.',
 'Đạo diễn trẻ khai máy bộ phim dài đầu tay. Fan, quảng cáo, đổi vai và những trò chơi diễn xuất — ai sẽ là ngôi sao được yêu thích nhất của đoàn?',
 'Cơ chế', '6 người', 6, '4h', 1.0, '/posters/ganhhatohop.jpg', 20),
('moitinh', 'Mối Tình Thiên Niên Kỷ', 'Năm 2000, phòng chat vẫn sáng đèn — và sáu mối tình chưa kịp nói lời tạm biệt.',
 'Sáu người bạn cũ gặp lại nhau trong phòng chat “Tinh Anh Thiên Hy” của năm thiên niên kỷ. Mỗi người giữ một cuốn nhật ký khóa kín, một mối tình dang dở và những câu hỏi bảo mật không dễ trả lời. Hãy lần theo ký ức để mở khóa bí mật suốt hai mươi năm — và xem ai còn nhớ, ai đã quên.',
 'Khôi phục', '6 người', 6, '4 - 5h', 3.0, null, 30);

notify pgrst, 'reload schema';
