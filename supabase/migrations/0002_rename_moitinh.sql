-- Đổi tên kịch bản "Mối Tình Đẫm Máu" → "Mối Tình Thiên Niên Kỷ" trên database đang chạy.
-- Chạy trong Supabase → SQL Editor. An toàn khi chạy lại; KHÔNG xóa phòng nào (khác với 0001).
update public.scenarios set title = 'Mối Tình Thiên Niên Kỷ' where id = 'moitinh';
