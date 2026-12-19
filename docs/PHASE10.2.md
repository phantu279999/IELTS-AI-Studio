# Sổ từ vựng cá nhân · 10.2

## Cập nhật từ 10.1

Sao lưu cơ sở dữ liệu trước khi cập nhật. Giải nén vào thư mục tạm, chép mã nguồn vào đúng thư mục dự án đang dùng, giữ tệp `.env` và tên dự án Compose cũ để dùng lại volume. Không chạy `docker compose down -v` khi nâng cấp. Nếu cài mới, làm theo README để tạo cấu hình.

Trong thư mục chứa docker-compose.yml, chạy

```sh
docker compose up -d --build
docker compose ps
docker compose logs --tail=80 backend
```

Backend tự tạo ba bảng study_decks, study_cards, dictionary_entries khi khởi động. Nếu bạn dùng Alembic và đã ở 0009_writing_visuals, chạy `docker compose exec backend alembic upgrade head`. Redis vẫn dùng cổng máy chủ 6380 theo mặc định.

## Thử trong vài phút

1. Đăng nhập tại [Sổ từ vựng](http://localhost:3000/vocabulary). Chọn **Tạo bộ từ** và đặt tên “Môi trường”.
2. Chọn **Thêm từ → Tệp → Tải CSV mẫu**, chọn lại tệp vừa tải, xem trước 6 thẻ rồi lưu. Hoặc dán mỗi từ trên một dòng, dùng Tab để tách từ và nghĩa. Hỗ trợ CSV UTF-8, TSV, TXT và trang đầu của XLSX, tối đa 500 thẻ và 2 MB. Khi có tiêu đề, dùng tên cột theo tệp mẫu. Thẻ trùng cả từ và nghĩa sẽ bị bỏ qua.
3. Bật **Đọc khi chuyển thẻ** rồi mở Flashcard. Chọn giọng Anh – Mỹ hoặc Anh – Anh và tốc độ từ 0,5 đến 1,25 lần. Nếu trình duyệt chặn phát tự động, nhấn nút nghe. Tùy chọn giọng được lưu trên trình duyệt.
4. Trong **Nghe liên tục**, tắt rồi bật lại các phần theo thứ tự muốn nghe. Chọn khoảng nghỉ và số lần lặp rồi bấm **Phát từ thẻ này**. Nếu thiếu giọng tiếng Việt, thử nguồn máy chủ.
5. Thử trắc nghiệm, gõ từ, nghe từ, chép câu, ghép cặp, điền khuyết hoặc kiểm tra nhanh tối đa 10 thẻ. Điền khuyết cần câu ví dụ chứa từ. Mở **Ôn đến hạn** để ôn theo SM-2. Các lượt chấm có cập nhật lịch kể cả khi làm lại. Nghe liên tục không đổi lịch. Đổi từ hoặc nghĩa sẽ đặt lại tiến độ của thẻ.
6. Vào [Kho từ IELTS](http://localhost:3000/vocabulary/library) để tiếp tục lịch ôn cũ. Khi xem kết quả thi sau khi nộp bài, bôi đen từ tiếng Anh trong phần kết quả và chọn **Lưu từ**.

## Dữ liệu và chi phí

- Bộ mới mặc định riêng tư. Bộ công khai có trong danh sách chung. Ai có liên kết hợp lệ cũng xem được bộ chia sẻ qua liên kết. Đổi về riêng tư để thu hồi liên kết. Bản sao đã tạo vẫn tồn tại. Ghi chú riêng và tiến độ không hiển thị cho người khác. Các trường còn lại, gồm câu ví dụ, sẽ được chia sẻ.
- Phát âm không yêu cầu khóa AI. Giọng trình duyệt tùy thiết bị. Máy chủ Docker dùng eSpeak NG, tổng hợp lần đầu khi cần phát và dùng lại WAV cùng nội dung và giọng. Volume vocabulary_audio chứa tệp WAV. Máy chủ dọn tệp quá 30 ngày khi tạo âm thanh mới. Tránh dùng thông tin nhạy cảm làm câu ví dụ.
- Với LLM_PROVIDER=mock, có thể tự nhập, tra kho, lọc từ theo độ dài và luyện tập. Muốn AI bổ sung trường trống hoặc chọn cụm từ, cấu hình LLM_PROVIDER và khóa tương ứng trong .env theo README rồi cập nhật container backend. Prompt nằm trong backend/prompts/vocabulary.txt. Kiểm tra nghĩa và phiên âm trước khi lưu.
- Tra thông thường tận dụng kho có sẵn và kết quả AI của các từ đơn tiếng Anh. Tra AI theo ngữ cảnh gửi từ và đoạn xung quanh cho nhà cung cấp, không đưa kết quả này vào kho chung. Chọn AI trích từ sẽ gửi đoạn văn người dùng nhập. Nhà cung cấp có thể tính phí.
