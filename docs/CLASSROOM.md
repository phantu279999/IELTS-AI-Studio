# ProjectLearnEN Classroom Edition · Phase 18–27

## Cài đặt và nâng cấp từ bản 17

Tải gói ZIP rồi giải nén. Nếu đang dùng bản 17, sao lưu PostgreSQL, tệp cấu hình và volume âm thanh. Giữ đúng tên project Compose đang dùng để kết nối lại các volume cũ. Kiểm tra bằng `docker compose ls`. Với máy đã có container projectlearnen-postgres-1, tên project là projectlearnen. Giữ nguyên .env hiện có, không ghi đè bằng .env.example. Nếu cài mới, xem hướng dẫn về biến môi trường và tài khoản quản trị trong README.

Tại thư mục chứa docker-compose.yml mới và .env, chạy

```bash
docker compose -p projectlearnen config --quiet
docker compose -p projectlearnen up -d --build
docker compose -p projectlearnen ps
docker compose -p projectlearnen logs --tail=80 backend
```

Nếu project cũ có tên khác, thay projectlearnen bằng tên cũ. Không dùng down -v. Bản này cần build lại để cài ReportLab và phông tiếng Việt. PostgreSQL và Redis chỉ dùng mạng Compose, không chiếm cổng 5432, 5433, 6379 hoặc 6380 trên máy. Giữ các địa chỉ nội bộ postgres:5432 và redis:6379 trong .env. Các công cụ kết nối trực tiếp qua localhost cần cấu hình cổng riêng nếu có nhu cầu. Mặc định frontend ở cổng 3000 và backend ở 8000.

Ứng dụng tự tạo 12 bảng mới khi backend khởi động. Hệ thống quản lý schema bằng Alembic đã ở 0011_exam_clock có thể chạy `docker compose -p projectlearnen exec backend alembic upgrade head` để ghi nhận 0012_classrooms. Không chạy lại các migration cũ từ đầu với cơ sở dữ liệu đã có dữ liệu nhưng chưa dùng Alembic.

## Thử một lớp trong 5 bước

1. Trên [Lớp học của tôi](http://localhost:3000/classroom), tài khoản thường mở **Bạn là giáo viên?**, nhập giới thiệu và gửi yêu cầu. Dùng tài khoản quản trị vào cùng trang, chọn **Duyệt giáo viên và hạn mức**. Duyệt tài khoản, đặt lượt chấm nếu dùng nhà cung cấp thật. Giáo viên tải lại trang. Vai trò lớp học độc lập với quyền quản trị. Không cần cấp Staff cho giáo viên.
2. Giáo viên chọn **Tạo lớp**. Ảnh lớp tùy chọn dưới 180 KB. Mặc định lớp cần duyệt học sinh. Trong **Cài đặt**, lấy mã hoặc sao chép liên kết mời. Có thể khóa mã, đổi mã hoặc chuyển sang tham gia tự do. Ngày bắt đầu và kết thúc lớp dùng để mô tả. Hạn làm bài do từng bài tập quy định. Lớp lưu trữ chuyển sang chỉ đọc, không lưu trữ khi còn lượt đang làm.
3. Đăng nhập tài khoản học sinh trong cửa sổ riêng tư hoặc trình duyệt khác, nhập mã. Giáo viên duyệt tại **Thành viên**. Để tạo nhóm, nhập tên, chọn học sinh, lưu. Lưu cùng tên để cập nhật danh sách nhóm. Người đã bị loại cần giáo viên duyệt lại.
4. Chọn **Giao bài → Chọn học sinh** hoặc **Nhóm nhỏ → Mini Test**. Nhập một dòng cho mỗi cặp câu hỏi và đáp án. Có thể sao chép ví dụ dưới đây. Chọn máy chấm và giáo viên duyệt, rồi giao bài. Bài này không cần API key.
5. Học sinh mở lớp, chọn **Bắt đầu làm bài**, trả lời và nộp. Giáo viên mở lượt nộp, xem kết quả, nhập điểm và nhận xét rồi chọn **Trả điểm** hoặc **Yêu cầu sửa và nộp lại**. Học sinh mở thông báo để xem. Mở **Phân tích** để lọc từng người và xuất PDF hoặc Excel.

```text
She ___ to school every day. (go) | goes
They ___ at home yesterday. (be) | were
He has ___ his homework. (finish) | finished
```

Mã học sinh và tài khoản ví dụ trong Classroom-Demo.html chỉ tồn tại ở bản minh họa. Bản HTML này không dùng backend. Làm mới trang sẽ đặt lại dữ liệu minh họa.

## Quyền và dữ liệu

- Người học thấy lớp đã được duyệt và các bài có tên mình trong danh sách nhận. Giao cả lớp lấy thành viên hoạt động tại thời điểm giao. Thêm học sinh mới không tự cấp bài trước đó. Giao nhiều lớp tạo bài riêng cho từng lớp trong cùng giao dịch. Lọc theo năng lực căn cứ điểm được trả gần nhất trong chính lớp đó. Người chưa có điểm không thuộc bộ lọc này.
- Giáo viên quản lý lớp mình sở hữu. Họ chỉ thấy bài học sinh sau khi nộp. Không cấp quyền xem bài thi tự học, sổ từ cá nhân hay dữ liệu ngoài lớp. Staff và Superuser là quản trị viên, có quyền giám sát các lớp. Học sinh bị loại mất quyền xem lớp, bảng điểm cũ vẫn thuộc hồ sơ lớp. Khi học sinh được duyệt lại, các lượt giao cũ trong lớp của họ có thể xem lại.
- Mỗi bài tập lưu bản sao đề và câu hỏi khi giao. Sửa đề gốc không thay đổi bài đã giao. File âm thanh của đề sử dụng địa chỉ nguồn nên cần giữ tệp gốc. Bài đăng trong lớp có thể kèm một tệp tối đa 12 MB và liên kết. Tệp đính kèm lưu trong cơ sở dữ liệu, chỉ thành viên đang có quyền mới tải từ API được. Liên kết ngoài tuân theo quyền chia sẻ của nơi lưu trữ. Không chia sẻ đường dẫn audio của đề có nội dung nhạy cảm.
- Bản nháp văn bản lưu trên trình duyệt và tự đồng bộ. Dữ liệu âm thanh lớn có thể vượt giới hạn lưu cục bộ. Dừng ghi, đợi hiện **Đã lưu** rồi mới nộp hoặc đóng tab. Không chỉnh cùng một lượt trên nhiều tab. Micro cần HTTPS hoặc localhost. Mỗi lần ghi trực tiếp tối đa 3 phút. Bản ghi bài làm tối đa khoảng 4,3 MB mỗi tệp, tổng dưới 18 MB. Nhận xét âm thanh tối đa khoảng 2,9 MB.
- Hạn thi do máy chủ kiểm soát. Khi không cho nộp muộn, hạn thực tế là thời điểm sớm hơn giữa hết giờ làm và hạn giao. Khi cho nộp muộn, thời lượng vẫn áp dụng. Giáo viên có thể cho sửa sau hạn bằng yêu cầu nộp lại. Lượt mới lưu riêng để đối chiếu. Nếu bị mất mạng, chỉ phần đã đến máy chủ trước hạn được tính. Bật/tắt tra từ và gợi ý áp dụng trong giao diện làm bài, không kiểm soát ứng dụng bên ngoài.
- Thông báo trong ứng dụng gồm bài mới, thông báo lớp, bài cần duyệt, điểm và yêu cầu sửa. Nhắc hạn tự động cho bài chưa nộp còn tối đa 24 giờ. Nút nhắc thủ công gồm cả lượt cần sửa. Tải lại trang để cập nhật thông báo. Không gửi SMS hay email. Lộ trình ở /plan ưu tiên hiển thị bài giáo viên giao trước lịch tự học.

## Các chế độ chấm

Reading, Listening sử dụng bộ so đáp án hiện có. Mini Test và từ vựng quy đổi tỷ lệ đúng sang thang 9, làm tròn tới 0,5. Bài tập từ vựng lấy tối đa 500 thẻ đầu của bộ thuộc giáo viên, yêu cầu gõ từ theo nghĩa tiếng Việt. Nội dung ghi chú riêng không được sao chép. Các điểm này phục vụ luyện tập.

Writing hỗ trợ Task 1, Task 2 và tự nhập đề. Speaking hỗ trợ ghi hoặc tải âm thanh theo câu hỏi. Các bài tự luận, sửa lỗi, nói theo và chép chính tả do giáo viên chấm tay. Full Mock Test giao một lần thành 5 phần riêng gồm Listening 30 phút, Reading 60 phút, Writing Task 1 và 2 lần lượt 20 và 40 phút, Speaking 15 phút. Học sinh mở từng phần và nhận điểm riêng, không có điểm IELTS tổng hợp được chứng nhận.

- Tự động trả điểm chỉ áp dụng khi có kết quả thật. Kết quả mô phỏng luôn chuyển giáo viên duyệt và không duyệt hàng loạt.
- Chấm trước rồi duyệt giữ kín kết quả máy đến khi giáo viên trả bài. Giáo viên đặt điểm cuối, nhập điểm tiêu chí, chọn trích dẫn, thêm góp ý, ẩn nhận xét máy không phù hợp, thêm liên kết và ghi âm. Điểm máy, điểm giáo viên và lịch sử chấm được lưu riêng.
- Cấu hình công bố đáp án và bài mẫu điều khiển phần đáp án chuẩn sau khi trả bài. Giáo viên vẫn cần tránh để lộ đáp án trong nhận xét nếu lớp còn đang thi.
- Thống kê dùng nhóm lỗi có sẵn và nhãn giáo viên theo lượt đã nộp, mỗi nhóm lỗi tính một lần mỗi lượt. Số học sinh mắc lỗi tính theo tài khoản khác nhau. Chọn nhóm lỗi để tạo Mini Test cho các học sinh đó. AI nhận tên chủ đề và tần suất tổng hợp, không nhận danh sách tên. Kiểm tra đề trước khi bấm giao. Gợi ý AI, tạo bài bổ sung và chấm bài thật có thể phát sinh phí.

## Hàng đợi và hạn mức

PostgreSQL lưu công việc chấm và trạng thái. Redis dùng danh sách learnen:grades:v1 chứa ID công việc. Worker trong backend xử lý tối đa bốn việc mỗi đợt, quét thêm cơ sở dữ liệu để phục hồi việc bị gián đoạn. Worker khóa bài quá hạn chạy riêng. Khi Redis mất kết nối sau khởi động, backend có thể tiếp tục bằng cơ sở dữ liệu. Docker Compose vẫn đợi Redis và PostgreSQL khỏe khi khởi động.

Hạn mức chấm AI tính theo tháng UTC+7, mặc định 0 cho đến khi quản trị viên cấp. Mỗi phần Writing hoặc Speaking có dùng dịch vụ thật tính một lượt chấm, không phải một token hay một request. Nguồn mặc định là giáo viên, có thể chọn học sinh khi học sinh đồng ý. Chỉ quản trị viên được cấp bài dùng hạn mức chung nền tảng. Hết hạn mức sẽ chuyển chấm tay. Sau khi cấp thêm, giáo viên có thể chọn thử chấm lại. Tối đa 3 lần thử tự động khi lỗi dịch vụ, có hoàn lượt nội bộ khi thất bại cuối cùng. Phí nhà cung cấp có thể vẫn phát sinh. Hạn mức này không bao gồm câu hỏi gợi ý hoặc tạo đề bằng AI. Theo dõi token báo về ở /admin/evaluation. Cấu hình dịch vụ theo README. Tắt cả LLM và STT bằng mock khi chỉ thử ngoại tuyến.

## Kiểm tra và triển khai

Dùng Python 3.12, cài backend/requirements.txt và chạy python -m pytest -q trong backend. PDF dùng DejaVu Sans có sẵn trong Dockerfile. Frontend dùng npm ci và npm run build. Kiểm thử bao gồm phân quyền lớp, lọc người nhận, thời hạn, bài sửa, giao gói nhiều kỹ năng, quyền tệp, điểm ẩn, hạn mức, PDF và XLSX. Trước khi mở lớp thật, kiểm tra micro, đồng bộ nhiều thiết bị, tải đồng thời, nhà cung cấp AI, PostgreSQL và Redis trên máy chủ của bạn.
