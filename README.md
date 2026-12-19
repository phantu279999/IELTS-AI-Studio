# ProjectLearnEN Classroom Edition · Phase 35

**[Triển khai VPS, cập nhật và phục hồi](DEPLOYMENT.md)**

Bản local tiếp tục dùng docker-compose.yml. Bản production dùng docker-compose.prod.yml riêng và không đọc mật khẩu mẫu từ hướng dẫn local.

**[Hướng dẫn cài bản 27, tạo lớp, giao và chấm bài](docs/CLASSROOM.md)**

Mở frontend/Classroom-Demo.html để xem thử luồng giáo viên và học sinh. Bản đầy đủ nằm tại [Lớp học của tôi](http://localhost:3000/classroom).

**[Hướng dẫn nâng cấp 11–17, phòng thi, lộ trình và kiểm định AI](docs/PHASE11-17.md)**

Mở frontend/Listening-Demo.html để thử bài nghe ngoại tuyến. Tệp mẫu dùng để tạo đề nằm trong examples/phase17.

**[Cập nhật sổ từ cá nhân, phát âm và 10 chế độ học](docs/PHASE10.2.md)**

**[Cách cập nhật, thêm ảnh và cấu hình chấm Task 1](docs/PHASE10.1.md)**

Mở frontend/Writing-Charts-Demo.html để thử kéo thả và phóng to ảnh ngay trên máy.

Ứng dụng luyện thi tiếng Anh với FastAPI, Next.js, PostgreSQL và Redis. Bản này tập trung vào IELTS Writing. Bài minh họa nằm ở `/demo`. Điểm luyện tập không phải kết quả IELTS chính thức.

## Mở bản thử

Mở `Writing-Demo.html` bằng trình duyệt để xem cách đọc điểm, chọn tiêu chí và tô sáng lỗi trong một bài rút gọn. Dữ liệu được soạn sẵn. Bản HTML không lưu tiến độ, không gọi mạng và không gửi bài cho AI. Nếu trình xem tệp chỉ hiển thị ảnh tĩnh, tải về mở bằng trình duyệt.

## Chạy dự án

Cần Docker và Docker Compose v2. Trong thư mục chứa docker-compose.yml, nếu cài mới, sao chép .env.example thành .env. Trên Linux hoặc macOS dùng `cp .env.example .env`. Trên PowerShell dùng `Copy-Item .env.example .env`. Giữ nguyên .env của bản cài cũ nếu đang nâng cấp, thay các khóa đã từng chia sẻ. Đặt JWT_SECRET_KEY ngẫu nhiên, DEFAULT_ADMIN_PASSWORD riêng và cấu hình cơ sở dữ liệu trước khi khởi tạo. Tài khoản quản trị được tạo ở lần khởi động đầu. Đổi biến khởi tạo không đặt lại mật khẩu của người dùng đang tồn tại.

```sh
docker compose up -d --build
docker compose logs -f backend
```

Mở [thư viện](http://localhost:3000), [bài chấm thử](http://localhost:3000/demo) hoặc [tài liệu API](http://localhost:8000/docs). Chạy `docker compose stop` để dừng và giữ dữ liệu. Khi nâng cấp, sao lưu DB và giữ đúng tên dự án Compose, volume PostgreSQL, volume âm thanh cùng cấu hình DB cũ. Không xóa volume. Ứng dụng tạo bảng writing_notes còn thiếu khi khởi động. Nếu đã quản lý bằng Alembic ở revision 0007 hoặc 0008, dùng `docker compose run --rm backend alembic upgrade head` sau khi build image mới. Không chạy lại toàn bộ migration trên DB cũ chưa có lịch sử Alembic.

## Bật chấm thật

Mặc định `LLM_PROVIDER=mock` để thử. Muốn chấm AI, đặt `LLM_PROVIDER=groq` và điền GROQ_API_KEY trong .env, hoặc chọn gemini và GEMINI_API_KEY, hoặc openai và OPENAI_API_KEY. Chọn model có sẵn trên tài khoản tương ứng. Với `auto`, đặt LLM_FALLBACK_ORDER theo thứ tự mong muốn, ví dụ groq,gemini. Chạy `docker compose up -d --force-recreate backend` sau khi sửa cấu hình. Chỉ gửi bài thật khi đã có quyền xử lý nội dung với dịch vụ được chọn. Khi dùng auto có thể có nhiều dịch vụ tiếp nhận cùng bài nếu dịch vụ đầu gặp lỗi.

1. Đăng nhập, chọn Writing, mở đề, nhập bài và nộp. Có thể nộp riêng một Task để luyện.
2. Mở **Đáp ứng đề** hoặc **Chữa câu** và chọn dẫn chứng. Dùng **Nâng cấp** hoặc **Bài mẫu** khi thực sự cần. Lần tạo đầu có thể phát sinh phí AI.
3. Mở **Sổ lỗi Writing** để luyện phần tô vàng. Hệ thống so khớp đáp án gợi ý, phân biệt chữ hoa và dấu câu. Một cách viết khác vẫn có thể đúng. Mục Đã sửa cho phép ôn lại.
4. Quản trị viên vào **AI chấm Writing** để xem token hoặc sửa hướng dẫn từng Task. Bản mới áp dụng cho các lần chấm tiếp theo. Để khôi phục, chọn bản trước rồi lưu lại.

Xem [ghi chú kỹ thuật và giới hạn](docs/PHASE7-10.md) trước khi triển khai cho học viên.
