# ProjectLearnEN 17 · Hướng dẫn sử dụng

## Nâng cấp từ 10.2

1. Sao lưu PostgreSQL, các volume chứa tệp và cấu hình hiện tại. Giữ lại thư mục cũ để có thể quay lại.
2. Giải nén vào thư mục tạm rồi cập nhật mã nguồn trong thư mục dự án đang chạy. Giữ nguyên tệp `.env`, tên dự án Compose và thông tin kết nối PostgreSQL. Không dùng `docker compose down -v` trong quá trình nâng cấp.
3. Tại thư mục chứa docker-compose.yml, chạy

```sh
docker compose up -d --build
docker compose ps
docker compose logs --tail=80 backend
```

Backend cài thêm Poppler, Tesseract tiếng Anh và FFmpeg. Lần build đầu cần tải các gói này. Mặc định Redis dùng cổng máy chủ 6380. Backend tự bổ sung deadline và exam_mode vào exam_sessions. Các phiên 10.2 không bị gán hạn nộp. Nếu dùng Alembic và đang ở 0010_study_decks, chạy `docker compose exec backend alembic upgrade head` để đánh dấu 0011_exam_clock. Không áp lại toàn bộ migration cho cơ sở dữ liệu cũ không có lịch sử Alembic.

Nếu cài mới, xem README để tạo .env và tài khoản quản trị. Mở [trang chủ](http://localhost:3000) và đăng nhập.

## Thử ngay bằng dữ liệu mẫu

Mở frontend/Listening-Demo.html bằng trình duyệt để thử phát lại, chép lời, A–B và nói theo. Bản này chạy ngoại tuyến với giọng tổng hợp và kết quả mẫu. Để lưu dữ liệu vào hệ thống, làm theo các bước sau.

1. Vào [Tạo đề](http://localhost:3000/import), chọn Listening. Tắt gửi STT. Chọn examples/phase17/garden.mp3 ở ô âm thanh, sau đó chọn examples/phase17/listening.txt ở ô tài liệu.
2. Bấm **Tách theo dòng**, đặt tên đề, kiểm tra ba đáp án rồi lưu riêng tư. Chọn **Tài liệu của tôi**, mở bài thi. Thử trả lời Saturday, coffee, wooden bridge. Kết quả dự kiến là 2/3. Mở câu 2, nghe lại bằng chứng và đối chiếu với water. Điểm quy đổi từ đề ngắn chỉ có ý nghĩa luyện tập.
3. Tạo đề Reading theo cách tương tự với examples/phase17/reading.txt. Chọn câu sai để xem câu gốc được tô sáng. Tài liệu cũ chỉ hiện bằng chứng khi có trích dẫn xác minh được.
4. Vào [Lộ trình](http://localhost:3000/plan) để đặt mục tiêu. Trang sử dụng dữ liệu của tài khoản đang đăng nhập.

## 11 · Phòng thi

Chọn Thi có giờ, Luyện tự do hoặc Học có gợi ý trên trang thư viện trước khi bắt đầu. Học có gợi ý mở lời giải Reading và Listening. Luyện tự do không giới hạn thời gian. Khi thi có giờ, server khóa việc sửa sau hạn. Tác vụ nền quét các phiên quá hạn mỗi 5 giây khi nhàn rỗi. Thời gian hoàn tất chấm có thể dài hơn. Nếu backend dừng, tác vụ tiếp tục khi backend chạy lại. Đề Writing trống hết giờ không có điểm.

Reading, Listening và Writing lưu bản nháp chưa đồng bộ trong trình duyệt và thử gửi lại sau khi có mạng. Chỉ bản đến máy chủ trước hạn được chấm. Ghi chú và đoạn đánh dấu nằm trên thiết bị. Tránh sửa cùng phiên trên nhiều tab. Speaking chỉ chấm các bản ghi đã tải lên thành công. Đồng hồ gồm cả thời gian kiểm tra micro.

[Phòng thi](http://localhost:3000/rooms) cho phép chọn một đề công khai mỗi kỹ năng theo thứ tự Listening, Reading, Writing, Speaking. Chia sẻ mã phòng cho tài khoản khác. Giờ mở là thời điểm được vào, mỗi phần tính giờ riêng khi người học bắt đầu. Sau mỗi phần, quay lại phòng rồi mở phần tiếp theo. Phòng này không phải thi đồng bộ có giám thị. Điểm từng phần thuộc tài khoản tương ứng.

## 12–13 · Chữa bài

- Trong kết quả Writing mở **Viết lại và so sánh**. Chọn bản đối chiếu, đưa vào ô sửa hoặc giữ nội dung trong ô hiện tại. Xem phần thay đổi, tự sửa hoặc áp dụng gợi ý có vị trí duy nhất. Lưu bản riêng, chấm lại Task hoặc chọn một đoạn để AI nhận xét. So sánh văn bản đánh dấu vùng khác nhau giữa tiền tố và hậu tố chung. Bản sửa không ghi đè bài gốc và không tính vào thống kê thi.
- Mỗi dòng không trống được tính là một đoạn. Nhận xét đoạn tập trung vào diễn đạt. Dùng chấm lại Task để kiểm tra toàn bài kèm hình nếu có. Khi dùng mock chỉ có kết quả chấm Task mô phỏng.
- Kết quả Reading và Listening hỗ trợ lọc theo dạng câu, làm lại, xem bằng chứng, lưu từ. Luyện lại so khớp đáp án mẫu, không thay điểm thi. Với transcript có mốc, chọn dòng để tua. Mốc bắt đầu hỗ trợ [12.50], [01:15], SRT và WebVTT cơ bản. Không có mốc thì dùng A và B thủ công. Luyện nói theo lưu tạm trong trình duyệt, tối đa 60 giây, cần quyền micro và HTTPS hoặc localhost.

## 14 · Nhập tài liệu

Hỗ trợ PDF văn bản tối đa 20 trang, PDF hoàn toàn là ảnh tối đa 6 trang, ảnh OCR tiếng Anh, DOCX, CSV, XLSX trang đầu tối đa 501 dòng và 8 cột, TXT UTF-8, SRT, VTT. Mỗi tài liệu tối đa 12 MB và 60.000 ký tự. Với PDF chứa lẫn chữ và ảnh, tách trang ảnh để OCR riêng. Chỉ nhập nguồn có quyền sử dụng. Kiểm tra lỗi OCR, đáp án, trích dẫn và thời lượng trước khi lưu.

Mẫu cột cho câu trả lời ngắn là `Câu hỏi | Đáp án | Trích dẫn nguyên văn`. Tách nhiều đáp án hợp lệ bằng dấu chấm phẩy. Có thể dùng Tab thay cho |. Nếu nhập Writing theo dòng, nội dung mặc định vào Task 2 và có thể chuyển sang Task 1. Thêm biểu đồ qua chức năng sửa tài liệu. Các dạng câu hỏi khác dùng trình biên soạn hoặc nhập JSON có sẵn.

Âm thanh hoặc video dưới 40 phút, tối đa 32 MB được chuyển sang MP3 mono. Nếu bật phiên âm, audio được gửi cho nhà cung cấp STT. Có thể tự nhập transcript để không gọi STT. Âm thanh được lưu khi tải lên, kể cả nếu chưa lưu đề. Tệp audio dùng đường dẫn phát trực tiếp của dự án, không nên dùng dữ liệu nhạy cảm. Tính năng AI tách đề có thể sinh câu hỏi nếu tài liệu chỉ chứa bài đọc. Luôn duyệt trước khi dùng.

## 15–16 · Lộ trình

Đặt band hiện tại và mục tiêu, ngày thi, quỹ thời gian, kỹ năng ưu tiên và chủ đề. Thi đầu vào dùng các đề bạn chọn trong phòng thi. Bảng điều khiển lấy tối đa 5 kết quả hoàn thành mỗi kỹ năng trong 120 lần chấm gần nhất sau lọc, bỏ qua chế độ có gợi ý và kết quả gắn nhãn mô phỏng. Kỹ năng chưa có điểm dùng band tự khai để xếp ưu tiên. Lịch phân bổ thời gian theo điểm thấp, ưu tiên cá nhân, thẻ đến hạn và sổ lỗi. Nhiệm vụ được đánh dấu thủ công, ngày mới theo UTC+7. Đây là kế hoạch theo ngày, không cam kết tăng band. Nút AI dùng dữ liệu tổng hợp và chủ đề để gợi ý bài tập. Kết quả được lưu lại trong ngày khi đầu vào không đổi.

## 17 · Kiểm định và chi phí

Chỉ quản trị viên vào được [Kiểm định AI](http://localhost:3000/admin/evaluation). Chọn một hoặc hai phiên bản prompt Writing đã lưu, nhập tối đa 10 bài văn bản kèm điểm giáo viên mỗi lượt. Các bài phải cùng Task, đã ẩn danh và được phép gửi. Từng lượt chấm có thể phát sinh phí. Xem sai số tuyệt đối trung bình, tỷ lệ trong ±0.5 và lệch trên 1 band. Lịch sử giữ số liệu, không lưu toàn văn bài chuẩn. Chế độ mô phỏng không tính các chỉ số kiểm định. Chưa có bộ điểm giáo viên thật đi kèm.

Chi phí tính từ token do nhà cung cấp báo và đơn giá USD chung do quản trị viên nhập cho một triệu token. Không tính phí STT, lượt gọi không có dữ liệu hay điều chỉnh riêng của nhà cung cấp. Đổi đơn giá sẽ tính lại số liệu trong ngày. Hạn mức theo tài khoản và toàn hệ thống là ngưỡng ước tính cho yêu cầu AI bổ trợ mới. Chấm bài thi vẫn chạy. Các lượt đồng thời có thể vượt ngưỡng. Cần cấu hình hạn mức tại nhà cung cấp nếu cần trần chi tiêu cứng.

## Kiểm tra kỹ thuật

Backend chạy `python -m pytest -q` sau khi cài requirements.txt. Frontend chạy `npm ci`, `npm run build`, `node render-check.cjs`, `node vocab-check.cjs`, `node study-check.cjs`. Dùng `node make-preview.cjs --listening` sau build để tạo lại bản HTML từ đề mẫu.

Đã kiểm tra cục bộ với SQLite, HTTP, Next.js production, nhà cung cấp mô phỏng và dữ liệu kiểm thử. Chưa xác minh Docker Compose với PostgreSQL và Redis thật, giao diện tương tác trên thiết bị, giọng micro hay dịch vụ AI/STT có phí. Kiểm tra các phần này trước khi cho học viên thi chính thức.
