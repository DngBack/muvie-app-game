-- Viết lại mô tả "Mối Tình Thiên Niên Kỷ" cho hợp tên mới (tagline + tóm tắt hiện trên thẻ kịch bản).
-- Chạy trong Supabase -> SQL Editor. An toàn khi chạy lại; KHÔNG xóa dữ liệu.
update public.scenarios
   set tagline  = 'Năm 2000, phòng chat vẫn sáng đèn — và sáu mối tình chưa kịp nói lời tạm biệt.',
       synopsis = 'Sáu người bạn cũ gặp lại nhau trong phòng chat “Tinh Anh Thiên Hy” của năm thiên niên kỷ. Mỗi người giữ một cuốn nhật ký khóa kín, một mối tình dang dở và những câu hỏi bảo mật không dễ trả lời. Hãy lần theo ký ức để mở khóa bí mật suốt hai mươi năm — và xem ai còn nhớ, ai đã quên.'
 where id = 'moitinh';
