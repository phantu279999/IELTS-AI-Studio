# ProjectLearnEN 35 · Triển khai trên một VPS Ubuntu

Gói này gồm mã nguồn và công cụ triển khai. Bản demo web công khai vẫn độc lập. Chỉ chạy các lệnh dưới đây trên máy bạn quản lý. Không dùng thông tin đăng nhập mặc định của bản local trên Internet.

## 1. Chọn cách bắt đầu

| Mục tiêu | Cách làm |
|---|---|
| Chạy thử tại máy cá nhân | Giữ .env cũ và dùng docker compose -p projectlearnen up -d --build |
| Website mới chưa có dữ liệu | Làm mục 2 rồi mục 4 |
| Mang dữ liệu lớp 27.1 lên VPS | Làm mục 2, mục 3 rồi mục 4 |
| Tự động cập nhật sau khi push main | Chạy thủ công thành công trước, sau đó làm mục 7 |

Phase 28 tách Compose production. Phase 29 cập nhật frontend, kiểm tra khóa và hạn tốc độ. Phase 30 dùng Caddy. Phase 31 gồm Alembic, backup và phục hồi. Phase 32 chạy GitHub Actions. Phase 33 kiểm tra sức khỏe và cảnh báo. Phase 34 giới hạn AI. Phase 35 kiểm thử tải và rollback ứng dụng.

## 2. Chuẩn bị máy chủ

- Bắt đầu với Ubuntu 24.04, 4 vCPU, 8 GB RAM, 80 GB SSD nếu build ngay trên VPS. Đây là cấu hình gợi ý, chưa đo sức chứa phòng thi.
- Cài Docker Engine và Compose v2 mới có hỗ trợ up --wait theo [hướng dẫn Ubuntu](https://docs.docker.com/engine/install/ubuntu/). Dùng tài khoản riêng có quyền quản lý Docker. Chỉ cấp quyền này cho người tin cậy.
- Trỏ DNS A của tên miền thật đến IPv4 VPS. Chỉ tạo AAAA nếu IPv6 hoạt động. Mở 80 và 443 TCP. Giới hạn SSH cho quản trị và đường triển khai CI. Bảo đảm hai cổng web chưa bị Nginx hoặc dịch vụ khác dùng. Nếu dùng Cloudflare, lúc khởi tạo nên dùng DNS only.
- Giải nén hoặc clone repo private vào ~/ProjectLearnEN. GitHub Actions cần bản clone trên nhánh main và deploy key chỉ đọc cho VPS. Giữ thư mục cố định. Chạy từ thư mục có docker-compose.prod.yml.

```bash
sudo apt update
sudo apt install -y git curl openssl python3 cron
cd ~/ProjectLearnEN
bash deployment/init.sh learn.example.com admin@example.com
bash deployment/preflight.sh
```

Thay tên miền và email ví dụ trước khi chạy. init.sh tạo .env.production quyền 600, từ chối ghi đè. Tài khoản đầu tiên có username admin và mật khẩu sinh ngẫu nhiên tại DEFAULT_ADMIN_PASSWORD. Lưu vào trình quản lý mật khẩu. Không đưa tệp này, thư mục backups hoặc .ops vào Git. Giữ bản sao mã hóa ở nơi khác. Không xuất các biến trùng tên trong shell vì chúng có thể thay giá trị của Compose. PostgreSQL dùng mật khẩu hex đã sinh, không tự thay sau lần khởi tạo volume.

## 3. Chuyển dữ liệu 27.1 nếu cần

Bản production dùng project projectlearnen-prod riêng. Không tự lấy volume projectlearnen ở máy cá nhân. Với 27.1 dùng đúng hai volume âm thanh mặc định, chạy từ thư mục bản cũ đang hoạt động. Thay đường dẫn script cho đúng vị trí bản mới.

```bash
OLD_PROJECT=projectlearnen bash ~/ProjectLearnEN/deployment/export27.sh
```

Backend cũ sẽ dừng ngắn để chụp dữ liệu rồi khởi động lại. Không cho học sinh tiếp tục nộp vào bản cũ sau khi chốt chuyển đổi. Chuyển nguyên thư mục legacy vừa tạo qua SSH đến ~/ProjectLearnEN/backups/ trên VPS. Chỉ khôi phục từ nguồn tin cậy. Nếu đổi nơi lưu audio hoặc dùng dịch vụ ngoài, sao chép riêng phần đó. Trước khi xuất, đổi mật khẩu admin mặc định trong bản cũ hoặc thực hiện bước xoay mật khẩu bên dưới.

```bash
cd ~/ProjectLearnEN
bash deployment/restore.sh backups/legacy-THAY_BANG_TEN_THAT --rehearse
bash deployment/restore.sh backups/legacy-THAY_BANG_TEN_THAT --empty-production
```

Chế độ rehearse dùng tên project ngẫu nhiên, chạy migration và truy vấn số tài khoản, sau đó xóa riêng volume thử khi thành công. Chế độ empty-production chỉ chạy trên máy đích chưa có volume của project production. Nếu lỗi giữa chừng, kiểm tra volume tạo dở trước khi thử lại. Không xóa volume thật. Với cơ sở dữ liệu chưa có Alembic, chương trình kiểm tra các bảng và cột 27.1 trước khi đánh dấu mốc 0012 rồi nâng lên 0013. Không tự ép stamp cho database cũ thiếu cột.

Đổi biến môi trường không đổi mật khẩu tài khoản đã có. Nếu cần thay mật khẩu admin sau phục hồi, đặt DEFAULT_ADMIN_EMAIL đúng email của tài khoản admin cũ. Lệnh sau ghi đè mật khẩu của đúng superuser tên admin có email khớp. Thay JWT_SECRET_KEY bằng giá trị mới khi cần thu hồi token cũ. Lệnh này dùng image restore do bước phục hồi vừa build.

```bash
RELEASE=restore docker compose -p projectlearnen-prod --env-file .env.production -f docker-compose.prod.yml run --rm --no-deps backend python -m app.rotate_admin
```

## 4. Xuất bản và kiểm tra

```bash
bash deployment/deploy.sh
bash deployment/healthcheck.sh
bash deployment/schedule.sh install
```

deploy.sh build image gắn mã phiên bản, kiểm tra Caddy, khởi động PostgreSQL và Redis, tạm ngừng backend, sao lưu nếu đã có dữ liệu, chạy migration, bật ứng dụng và thử HTTPS. API công khai dùng https://TEN-MIEN/api/v1. Đổi domain cần chạy deploy lại do địa chỉ API được đóng vào frontend lúc build. Chỉ Caddy công bố cổng. Không mở trực tiếp cổng 3000, 8000, 5432 hoặc 6379. Không chạy song song Compose local trên VPS.

Đăng nhập admin, đăng ký hai tài khoản thử riêng và duyệt giáo viên ở /classroom. Xác nhận học sinh nhận Mini Test, nộp bài, giáo viên trả điểm. Kiểm tra micro HTTPS và tải lại file âm thanh trước khi dùng chính thức. Nếu trang chưa mở được, kiểm tra DNS, firewall, log Caddy rồi backend.

```bash
source deployment/common.sh
dc ps
dc logs --tail=100 caddy backend frontend
```

Các lệnh source nên dùng trong shell Bash riêng vì bật kiểm tra lỗi nghiêm ngặt. Không chia sẻ log chưa loại bỏ thông tin cá nhân.

## 5. Theo dõi, AI và chi phí

- /api/v1/health kiểm tra tiến trình. /api/v1/ready kiểm tra PostgreSQL, bảng hạn mức và Redis. Nếu Redis mất kết nối, production trả 503 cho yêu cầu cần kiểm tra tốc độ. Mặc định 15 lần đăng nhập hoặc đăng ký và 600 yêu cầu API khác mỗi phút trên mỗi IP. Điều chỉnh AUTH_PER_MINUTE và API_PER_MINUTE nếu học sinh dùng chung mạng.
- Cron chạy backup lúc 03 giờ 15 theo giờ VPS và kiểm tra mỗi 5 phút. Xem crontab -l. Gỡ hai lịch bằng bash deployment/schedule.sh remove. Cảnh báo khi API hoặc trang đăng nhập lỗi, hoặc phân vùng dự án đạt 85%. Xem journalctl -t projectlearnen và .ops/status. Muốn nhận webhook, lưu URL HTTPS nhận JSON có trường text vào .ops/webhook với quyền 600. Script gửi khi trạng thái đổi. Cần giám sát bên ngoài nếu muốn phát hiện cả trường hợp VPS mất điện.
- Mặc định LLM_PROVIDER và STT_PROVIDER là mock, AI_DAILY_CALLS=0 chặn gọi dịch vụ trả phí. Để thử Groq, cấu hình GROQ_API_KEY, LLM_PROVIDER=groq, STT_PROVIDER=groq, AI_DAILY_CALLS=50 rồi deploy lại. Chấm phát âm vẫn mô phỏng nếu PRONUNCIATION_PROVIDER=mock. Chỉ gửi bài và âm thanh khi được phép.
- /admin/evaluation hiển thị bộ đếm chung. Mỗi lần gọi qua các adapter AI và giọng nói đã tích hợp sử dụng một lượt kể cả khi gửi lỗi hoặc ứng dụng thử lại. Bộ đếm PostgreSQL đổi ngày theo UTC+7. Phần ngân sách USD vẫn là ước tính theo token và đơn giá admin nhập. Phí âm thanh và lần thử nội bộ của nhà cung cấp có thể khác. Đặt giới hạn thanh toán tại nhà cung cấp. Cấp riêng hạn mức giáo viên trong /classroom.
- Log container xoay tối đa 4 tệp 10 MB mỗi dịch vụ. Kiểm tra dung lượng Docker, log cron và thư mục backup định kỳ. Giữ cả image hiện tại và trước đó.

## 6. Sao lưu, khôi phục và quay về phiên bản trước

```bash
bash deployment/backup.sh
bash deployment/restore.sh backups/TEN_BAN_SAO --rehearse
bash deployment/rollback.sh
```

Đây là ba thao tác độc lập. Chỉ chạy rollback khi cần và đã có lần triển khai thành công trước. Backup dừng backend trong lúc chụp PostgreSQL và hai volume audio. Thư mục hoàn chỉnh có db.dump, media.tar.gz, release và SHA256SUMS. Bản định kỳ cũ hơn khoảng 14 ngày được dọn sau khi có bản mới. Tệp mật khẩu, Redis và chứng chỉ TLS không nằm trong backup. Sao chép bản mã hóa khỏi VPS. Khi máy hỏng, làm lại mục 2 và phục hồi trên máy sạch như mục 3. Không sử dụng down -v đối với production.

Rollback đổi hai image ứng dụng và kiểm tra HTTPS, giữ nguyên schema, dữ liệu, Caddy và cấu hình hiện hành. Chỉ tự quay về image cũ khi lỗi trong bước thay thế và đã có bản chạy tốt. Không cứu được migration phá vỡ tương thích hoặc lỗi DNS. Khi cần quay về database cũ, ngừng ghi và khôi phục vào máy sạch, đối chiếu bài nộp rồi chuyển lưu lượng. Không ghi đè dữ liệu đang dùng.

## 7. GitHub Actions

Đẩy cả .github/workflows/production.yml lên repository private. Pipeline kiểm thử backend, audit dependency frontend, build, kiểm tra Compose, chạy migration hai lần, thử đăng nhập, tải đọc và khôi phục thử. Máy chạy CI không dùng khóa AI thật. Bước deploy tắt theo mặc định.

1. Tạo GitHub Environment production. Trong environment secrets đặt VPS_HOST, VPS_USER, VPS_SSH_KEY và VPS_KNOWN_HOSTS. Giá trị cuối là dòng known_hosts đã đối chiếu fingerprint qua console VPS. Dùng SSH cổng 22. Tách khóa truy cập từ Actions đến VPS và khóa chỉ đọc từ VPS đến GitHub.
2. Đảm bảo runner truy cập được SSH qua quy tắc mạng được kiểm soát. Giữ nhánh main được bảo vệ. Trên VPS, ~/ProjectLearnEN phải là Git clone sạch có origin và có thể fetch mà không hỏi mật khẩu.
3. Đặt repository variable DEPLOY_ENABLED=true khi sẵn sàng. Chạy workflow_dispatch trên main hoặc push main. Máy đích chỉ nhận đúng commit đã kiểm tra, cập nhật fast-forward, build lại trên VPS và chạy deploy.sh. Không dùng khóa cá nhân hoặc mật khẩu quản trị ứng dụng trong workflow.

## 8. Đo tải

```bash
python3 deployment/load.py https://learn.example.com --requests 100 --workers 8
```

Chỉ chạy trên website của bạn. Script đọc readiness, thất bại nếu có lỗi hoặc p95 vượt 1500 ms. Bài kiểm tra CI riêng đọc /classroom sau đăng nhập 60 lần với 6 luồng. Không chạy smoke.py trên hệ thống thật. Các phép đo này chưa mô phỏng cả lớp nộp bài Speaking hoặc chờ AI cùng lúc. Hãy thử một lớp nhỏ trước khi mở rộng.
