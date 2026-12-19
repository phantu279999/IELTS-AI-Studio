# Phase 10.1 · Hình minh họa Writing Task 1

## Nâng cấp từ Phase 7–10

1. Sao lưu cơ sở dữ liệu và giữ nguyên tệp .env, tên dự án Compose, thư mục chạy cũ và các volume hiện có. Giữ một bản sao các chỉnh sửa riêng của bạn. Chép mã mới vào thư mục cũ. Không xóa volume.
2. Đã thêm Pillow trong backend và thay đổi frontend, cần build lại. Chạy `docker compose up -d --build` trong thư mục chứa docker-compose.yml. Kiểm tra bằng `docker compose ps`. Nếu cần xem log, chạy `docker compose logs --tail=100 backend`.
3. Theo cấu hình mặc định, backend tự bổ sung bảng writing_visuals, exam_tests.visual_id và exam_sessions.writing_snapshot. Nếu đang dùng Alembic với DB đã có revision 0008, chạy `docker compose build backend` rồi `docker compose run --rm backend alembic upgrade head` trước khi mở dịch vụ mới. Không chạy lại lịch sử migration trên DB chưa được theo dõi bằng Alembic.
4. Để tránh xung đột cổng 6379, Redis mặc định mở tại 127.0.0.1 cổng 6380. Đặt REDIS_HOST_PORT trong .env nếu cần đổi. Kết nối nội bộ của backend vẫn là redis://redis:6379/0.

## Thêm ảnh

Mở **Tài liệu của tôi** hoặc **Quản trị tài liệu**, tạo hoặc sửa đề Writing, sang bước 2. Phần **Hình minh họa Task 1** nằm dưới ô nhập đề. Chọn tự nhận diện hoặc một dạng trong cột, đường, tròn, bảng, bản đồ, quy trình và kết hợp.

- Chọn nhiều tệp, kéo thả, hoặc dán bằng Ctrl + V hay Cmd + V. Tối đa 3 ảnh tĩnh PNG, JPEG, WebP. Mỗi ảnh tối đa 5 MiB và 16 triệu điểm ảnh. Đổi thứ tự bằng mũi tên, xóa từng ảnh, xem trước rồi lưu tài liệu.
- Với ảnh có đường dẫn, nhấn **Nhập từ URL**. Trình duyệt phải được trang nguồn cho phép đọc ảnh. Nếu bị từ chối, lưu tệp về máy rồi chọn tệp. Lưu đường dẫn đơn thuần chỉ cho phép hiển thị. Dịch vụ chấm không tự tải ảnh từ URL.
- Ảnh được gửi cùng đề dưới dạng data URL khi lưu. Backend giải mã, xoay đúng chiều, bỏ metadata, đặt nền trắng, chuyển JPEG với cạnh dài tối đa 2400 px và lưu trong cơ sở dữ liệu. Nếu có reverse proxy cần cho phép phần thân yêu cầu trên 20 MiB để chứa cả ba ảnh và phần mã hóa. Nên xem lại các nhãn nhỏ sau khi lưu.
- Phiên thi mới giữ phiên bản hình và nội dung câu hỏi lúc tạo phiên. Để dùng hình vừa bổ sung, bắt đầu phiên mới. Các phiên cũ hơn Phase 10.1 chỉ có thể dùng thông tin còn lưu tại thời điểm cập nhật. Phiên cũ chưa từng được chấm ảnh sẽ không tự được chấm lại.
- Trong phòng thi, bấm **Phóng to hình**, chuyển hình, dùng dấu cộng và trừ hoặc nhấn phần trăm để trở lại 100%. Mức thu phóng từ 50% đến 300%.

[Thử thao tác trên máy](http://localhost:3000/demo/charts) hoặc mở frontend/Writing-Charts-Demo.html bằng trình duyệt. Bản thử chỉ xử lý ảnh cục bộ, không lưu và không gọi AI.

## Bật chấm ảnh

Mặc định LLM_PROVIDER=mock không gọi API. Khi dùng AI thật, ảnh cùng đề, bài làm và hướng dẫn chấm sẽ được gửi đến nhà cung cấp. Chỉ dùng dữ liệu bạn được phép gửi. Điểm là ước tính. Ảnh có thể tốn thêm token.

Ví dụ .env nếu bạn đã cấu hình GROQ_API_KEY cho Groq

```dotenv
LLM_PROVIDER=groq
GROQ_MODEL=openai/gpt-oss-120b
VISION_PROVIDER=groq
VISION_MODEL=qwen/qwen3.8-27b
```

Hoặc dùng LLM_PROVIDER=groq cho văn bản và VISION_PROVIDER=openai, VISION_MODEL=gpt-4o-mini cho hình, với cả hai khóa dịch vụ. Với VISION_PROVIDER=gemini, dùng GEMINI_API_KEY và đặt VISION_MODEL theo model đọc được ảnh mà tài khoản có quyền dùng. Kiểm tra model khả dụng của tài khoản trước khi chấm. Sau khi đổi .env chạy `docker compose up -d --force-recreate backend`.

VISION_PROVIDER=auto chọn dịch vụ theo LLM_PROVIDER. Khi cả hai đều auto, chọn dịch vụ có khóa đầu tiên theo LLM_FALLBACK_ORDER. VISION_MODEL rỗng dùng model ảnh mặc định theo dịch vụ. VISION_PROVIDER=off tắt việc gửi ảnh. Hướng dẫn đối chiếu trong backend/prompts/visual.txt được ghép sau hướng dẫn Task 1, kể cả bản đã chỉnh trên trang quản trị. Task 2 không nhận ảnh.

## Đọc kết quả

Trong **Tổng quan** hoặc **Đáp ứng đề**, xem mục **Đối chiếu hình minh họa**. Chọn trích dẫn để tìm câu gốc. Hệ thống kiểm tra số thứ tự hình và trích dẫn trong bài. Độ chính xác của diễn giải hình phụ thuộc vào AI. Nếu thiếu ảnh, dịch vụ đọc ảnh không khả dụng hoặc phản hồi không đủ căn cứ, kết quả sẽ yêu cầu kiểm tra lại. Nếu vẫn chấm được văn bản, hệ thống ghi rõ giới hạn này. Nếu cả dịch vụ văn bản cũng lỗi, áp dụng luồng chờ chấm lại. Nếu đã lưu tệp, tính năng tạo bài mẫu và nâng cấp cũng sử dụng hình. Bài mẫu không gửi bài của học viên.

## Kiểm thử kỹ thuật

Trong backend chạy `python -m pytest -q` bằng Python 3.12 với requirements.txt đã cài và môi trường test riêng. Trong frontend chạy `npm ci`, `npm run build`, `node render-check.cjs`, `node make-preview.cjs --charts`. Kiểm thử AI dùng dữ liệu giả lập và kiểm tra cấu trúc request, chưa chứng nhận chất lượng đọc hình hoặc điểm thật.
