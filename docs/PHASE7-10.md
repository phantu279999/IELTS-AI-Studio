# Writing · Phase 7–10

Tài liệu lịch sử. Xem [Phase 10.1](PHASE10.1.md) cho các thay đổi liên quan đến ảnh, model thị giác và cấu hình Docker.

## 7. Prompt và token

Các file trong backend/prompts gồm writing_task1_system.txt, writing_task2_system.txt, feedback.txt và tutor.txt. Hai prompt chấm mặc định ghép hướng dẫn từng Task với feedback.txt. Mã phiên bản mặc định chứa mã băm nội dung. Khởi động lại backend sau khi sửa file. Phiên bản đã lưu qua trang /admin/skills có ưu tiên cao hơn file. Người có quyền staff hoặc superuser có thể xem, xuất bản, chọn lại bản cũ. Không đưa thông tin cá nhân hoặc khóa vào prompt. Giữ chỉ dẫn trích dẫn, trường JSON và tiêu chí chấm khi chỉnh sửa. Phiên bản đã dùng nằm trong evidence.task1.skill_version hoặc evidence.task2.skill_version.

Backend tái sử dụng hướng dẫn cố định ở đầu request. Đề rồi bài viết ở cuối. Không lưu hội thoại chung giữa học viên. API vẫn nhận phần hướng dẫn mỗi lần. Cache tiền tố do dịch vụ AI quyết định, không đảm bảo cache hit. Trang quản trị cộng token của 100 bản ghi chấm Writing gần nhất, không phải hóa đơn. cached_token_count nằm trong prompt_token_count. Token ghi nhận cho bài mẫu và nâng cấp lưu riêng trong writing_notes. Số 0 có thể do API không báo số liệu. Không tự tính chi phí theo bảng giá cố định.

## 8. Chấm và kiểm tra

Đường nộp bài dùng một request chính cho mỗi Task có bài viết, trừ retry và fallback. Giữ luồng cũ cho mock và các lệnh chấm độc lập tương thích. Python kiểm tra đủ bốn tiêu chí khác nhau, phạm vi điểm, trích dẫn và vị trí trong văn bản, rồi tính điểm. Task 2 dùng nhãn Task Response cho khóa task_achievement. Mức 1–5 và checklist là công cụ học tập. Các giới hạn band trong prompt và code là quy tắc luyện tập nội bộ. Cần đối chiếu bài đã được giáo viên chấm trước khi dùng điểm cho quyết định quan trọng. Đề Task 1 có hình ngoài được gắn cờ kiểm tra vì AI hiện chỉ nhận văn bản. Bản nâng cấp và bài mẫu cho trường hợp đó bị tắt.

Khi cấu hình dịch vụ thật mà thiếu khóa, luồng Writing đi vào NEEDS_RETRY và có thể chuyển FAILED khi hết lượt. Dùng thông tin simulation, model_version và result.score_label để phân biệt bài mô phỏng. Không dùng trường nhãn chung ở lớp tương thích cũ để xác định nguồn điểm. Bài mô phỏng không vào sổ lỗi hay trung bình Writing.

## 9. Giao diện

Thư viện có lối tắt theo kỹ năng, bộ lọc mở rộng, đề đang làm và bản xem thử. Kết quả có 8 mục, hai cột ở màn hình rộng và một cột khi hẹp. Dữ liệu chấm cũ thiếu checklist sẽ chỉ hiện yêu cầu. Khi tạo bài mẫu, chỉ gửi đề. Bản nâng cấp có bài cá nhân và được khóa theo chủ sở hữu. Dữ liệu trả về được lưu theo phiên bản hướng dẫn, đề và nội dung. Hai yêu cầu đầu đến đồng thời vẫn có thể gọi AI hai lần trước khi một kết quả được lưu. Đổi model không tự làm hết hạn bài mẫu.

## 10. Sổ lỗi

Chỉ đọc bài thuộc người dùng đang đăng nhập. Tổng hợp từ lần chấm thành công gần nhất mỗi phiên, gồm cả bài đang chờ giáo viên xem lại. Bỏ qua trích dẫn sai vị trí, lỗi trùng vị trí và thay thế không thay đổi. Lịch sử luyện, đánh dấu và trạng thái đúng lưu trong writing_notes. So sánh số lỗi của hai nhóm bài liên tiếp bằng nhau, tối đa 5 bài mỗi nhóm, không chuẩn hóa theo số từ. Nhóm lỗi phụ thuộc tên category của AI. Khi dữ liệu tăng nên phân trang và tổng hợp trước thay vì đọc lại lịch sử cho từng lần luyện.

## API mới dưới /api/v1

| Phương thức | Đường dẫn | Mục đích |
| --- | --- | --- |
| GET, POST | /admin/skills/{number} | Xem phiên bản và token, xuất bản với text và previous |
| GET | /me/writing/notebook | Lỗi, điểm, xu hướng của tài khoản |
| PUT | /me/writing/review/{item_id} | Gửi answer, saved hoặc reset |
| POST | /me/writing/{session_id}/{number}/sample | Lấy bài mẫu theo đề |
| POST | /me/writing/{session_id}/{number}/upgrade | Mở bản nâng cấp riêng |

## Kiểm tra

Dùng Python 3.12 và môi trường test riêng với LLM_PROVIDER=mock. Trong backend chạy `python -m pip install -r requirements.txt` rồi `python -m pytest -q`. Trong frontend dùng Node 22 hoặc 24, chạy `npm ci`, `npm run build`, `node render-check.cjs` rồi `node make-preview.cjs` để tạo lại bản HTML.

Đã chạy 107 kiểm thử với SQLite và provider mô phỏng, kiểm tra render React cho hai Task và build Next.js. Chưa gọi AI có phí, chưa đo cache hit thực tế, chưa kiểm thử Docker/PostgreSQL hoặc xác minh trực quan trên trình duyệt. Trước khi mở cho học viên, thử lại trên máy tính và điện thoại với bài có nhiều đoạn, hai Task, bài cũ, lỗi API và tài khoản khác nhau.
