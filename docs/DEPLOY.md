# Đưa web gia phả lên mạng

Hướng dẫn cho người quản trị kỹ thuật. Mô hình: **một máy chủ Linux chạy Docker, không mở cổng nào ra Internet**.
Người dùng đi qua Cloudflare, Cloudflare nối vào máy chủ bằng Tunnel (máy chủ tự kết nối ra ngoài).

```
Người dùng ──► Cloudflare (HTTPS, WAF, chống bot, giấu IP) ──► cloudflared ──► frontend (Next.js) ──► backend (FastAPI) ──► Postgres
                                                                                                 └─► R2 (ảnh)      worker, backup ──► R2 (backup)
```

## 1. Chuẩn bị

| Thứ cần có | Ghi chú |
|---|---|
| Máy chủ Linux (VPS) | 2 vCPU, 4 GB RAM, 40 GB đĩa là đủ để bắt đầu; xem mục 7 để chọn theo số người dùng cùng lúc. Ubuntu 24.04. |
| Docker + Docker Compose plugin | `curl -fsSL https://get.docker.com \| sh` |
| Tên miền trỏ về Cloudflare | Nameserver của domain đặt ở Cloudflare (gói Free là đủ). |
| Tài khoản Cloudflare | Dùng R2, Tunnel, Turnstile, WAF — đều có gói miễn phí. |
| Dịch vụ gửi email | Ví dụ Resend (3.000 thư/tháng miễn phí). Cần xác minh domain bằng vài bản ghi DNS (mục 2.6). |

**Khoá máy chủ:** chỉ đăng nhập SSH bằng khoá (tắt mật khẩu), bật firewall chặn mọi cổng vào trừ SSH:

```bash
sudo ufw default deny incoming && sudo ufw allow OpenSSH && sudo ufw enable
```

Không cần mở cổng 80/443: Tunnel đi ra ngoài, không ai kết nối thẳng vào máy chủ được.

## 2. Cloudflare

### 2.1 R2 — ảnh (đã có bucket `giapha-media`)
- **Settings → CORS policy**: thêm domain thật vào `AllowedOrigins` (giữ `http://localhost:3000` nếu còn dev):
  ```json
  [{ "AllowedOrigins": ["https://giapha.example.vn"], "AllowedMethods": ["PUT", "GET"],
     "AllowedHeaders": ["content-type"], "MaxAgeSeconds": 3600 }]
  ```
  Thiếu bước này thì tải ảnh lên trên web thật sẽ bị trình duyệt chặn.
- Token của app: **Object Read & Write**, chỉ bucket `giapha-media`.

### 2.2 R2 — backup (bucket mới)
1. Tạo bucket `giapha-backup` (để private).
2. **Settings → Object lifecycle rules → Add rule**: xoá object sau **30 ngày**.
3. Tạo **token riêng**: Object Read & Write, chỉ bucket `giapha-backup`. Không dùng chung token với app — nếu app bị chiếm quyền, kẻ tấn công không xoá được backup.

### 2.3 Tunnel
Zero Trust → **Networks → Tunnels → Create a tunnel** → chọn *Cloudflared* → đặt tên → chọn môi trường **Docker** → copy **token** (chuỗi sau `--token`).
Ở tab **Public Hostname**: domain `giapha.example.vn` → Service `HTTP` → `frontend:3000`.

### 2.4 Turnstile (chống bot ở đăng nhập/đăng ký/quên mật khẩu)
Turnstile → **Add widget** → domain `giapha.example.vn`, chế độ *Managed* → lấy **Site key** và **Secret key**.

### 2.5 Bảo vệ ở biên (Security)
- **SSL/TLS**: *Always Use HTTPS* bật; *Minimum TLS* 1.2.
- **Security → Bots**: bật *Bot Fight Mode*.
- **Security → WAF → Managed rules**: bật *Cloudflare Managed Ruleset* (gói Free có bộ luật cơ bản).
- **WAF → Custom rules** (gói Free được 5 luật):
  1. Chặn đường dẫn hay bị dò: `(http.request.uri.path contains "/.env") or (http.request.uri.path contains "/.git") or (http.request.uri.path contains "wp-") or (http.request.uri.path contains "phpmyadmin")` → *Block*.
  2. (Tuỳ chọn) Chỉ cho phép quốc gia cần thiết: `not ip.src.country in {"VN" ...}` → *Managed Challenge*.
- **WAF → Rate limiting rules**: `/api/auth/` quá 20 request / 10 giây / IP → *Block* 1 phút (backend cũng có giới hạn riêng).

### 2.6 Email — để thư không rơi vào spam
Gmail/Outlook tự quyết định thư vào hộp chính hay spam; không ai cam kết được 100%. Làm đủ các bước sau thì thư xác thực / đặt lại mật khẩu thường vào hộp chính:
1. Resend → **Domains → Add domain**: nên dùng tên miền phụ, ví dụ `mail.giapha.example.vn`. Resend đưa ra vài bản ghi **SPF** và **DKIM** → thêm vào Cloudflare **DNS** (chế độ *DNS only*, mây xám) → bấm *Verify*.
2. Thêm bản ghi **DMARC**: loại `TXT`, tên `_dmarc.giapha.example.vn`, giá trị `v=DMARC1; p=none; rua=mailto:<email-của-bạn>`. Sau vài tuần không có báo cáo lạ thì đổi `p=none` thành `p=quarantine`.
3. `EMAIL_FROM` trong `.env.prod` phải thuộc đúng tên miền đã xác minh. Không dùng địa chỉ `@gmail.com`.
4. Gửi thử tới https://www.mail-tester.com (đăng ký một tài khoản bằng địa chỉ họ cho) → nên đạt 9/10 trở lên.
5. Tên miền mới chưa có uy tín: mời người trong họ **từng đợt vài chục người**, đừng mời vài trăm người một lúc.
6. Nhắn bà con: nếu thư đầu tiên nằm trong spam, bấm **"Không phải thư rác"** — những thư sau sẽ vào hộp chính.

### 2.7 Thông báo đẩy (hiện trên điện thoại / máy tính)
Không cần đăng ký dịch vụ nào, không tốn phí. Sau khi build xong ở mục 3, tạo khoá:

```bash
docker compose -f docker-compose.prod.yml --env-file .env.prod run --rm --no-deps backend python -m app.cli new-push-key
```

Dán dòng in ra vào `.env.prod`, rồi chạy lại `up -d`. Lưu ý:
- Cần `https://` (Cloudflare Tunnel đã có sẵn).
- **Giữ nguyên khoá**: đổi khoá thì mọi người phải bật lại. Cất một bản cùng chỗ với `BACKUP_KEY`.
- iPhone/iPad (iOS 16.4 trở lên): phải thêm web vào màn hình chính rồi mở từ biểu tượng đó; trang Tài khoản có hướng dẫn.
- Worker gửi thông báo, nên máy chủ phải đi ra được Internet (Google, Apple, Mozilla, Microsoft).

## 3. Cài đặt trên máy chủ

```bash
git clone <repo> giapha && cd giapha
cp .env.prod.example .env.prod      # điền theo chú thích trong file
cp .env.backup.example .env.backup
chmod 600 .env.prod .env.backup
```

Tạo các giá trị bí mật:

```bash
python3 -c "import secrets; print(secrets.token_urlsafe(48))"   # SECRET_KEY
python3 -c "import secrets; print(secrets.token_urlsafe(32))"   # POSTGRES_PASSWORD, APP_DB_PASSWORD (hai giá trị khác nhau)
python3 -c "import secrets,base64; print(base64.b64encode(secrets.token_bytes(32)).decode())"  # BACKUP_KEY
```

> **BACKUP_KEY**: cất thêm một bản ở nơi khác máy chủ (trình quản lý mật khẩu). Mất khoá là mất toàn bộ backup.

Khởi động:

```bash
docker compose -f docker-compose.prod.yml --env-file .env.prod up -d --build
docker compose -f docker-compose.prod.yml --env-file .env.prod ps     # mọi dịch vụ "Up", migrate "Exited (0)"
```

Tạo tài khoản admin đầu tiên (hỏi email, họ tên, mật khẩu):

```bash
docker compose -f docker-compose.prod.yml --env-file .env.prod run --rm backend python -m app.cli create-admin
```

Mở `https://giapha.example.vn`, đăng nhập, bật xác thực 2 lớp ở trang **Tài khoản** (bắt buộc với admin) và **cất 10 mã khôi phục**.

### Hai user database
Lần đầu khởi tạo, Postgres tạo hai user (xem `deploy/db-init/10-app-role.sh`):
- `giapha`: chủ sở hữu bảng — chỉ dùng cho migration và khôi phục backup.
- `giapha_app`: backend, worker, backup dùng. Chỉ đọc/ghi dữ liệu; **không** tạo/xoá bảng, **không** sửa/xoá nhật ký thay đổi.

Script này chỉ chạy khi volume database còn trống. Nếu đã chạy compose trước khi có script, xoá volume (`docker compose ... down -v`, **mất dữ liệu**) hoặc tạo user bằng tay theo nội dung script.

## 4. Cập nhật phiên bản mới

```bash
git pull
docker compose -f docker-compose.prod.yml --env-file .env.prod up -d --build
```

Dịch vụ `migrate` tự chạy `alembic upgrade head` trước khi backend khởi động. Nên chạy một lần backup thủ công trước khi cập nhật lớn (mục 5).

## 5. Backup & khôi phục

Container `backup` chạy lúc **03:00 giờ Việt Nam** mỗi đêm: `pg_dump` → mã hoá AES-256-GCM → bucket `giapha-backup`, rồi tự giải mã lại để kiểm tra file đọc được.

```bash
B="docker compose -f docker-compose.prod.yml --env-file .env.prod exec backup python -m app.backup"
$B run                      # backup ngay
$B list                     # danh sách bản backup
$B verify giapha-20270101-030000.dump.enc
docker compose -f docker-compose.prod.yml --env-file .env.prod logs backup   # xem có "BACKUP LỖI" không
```

**Diễn tập khôi phục (nên làm mỗi 3 tháng)** — khôi phục vào database trống, không đụng dữ liệu thật:

```bash
C="docker compose -f docker-compose.prod.yml --env-file .env.prod"
$C exec db psql -U giapha -d giapha -c "CREATE DATABASE giapha_drill"
$C run --rm backup python -m app.backup restore <tên-backup> \
   --target-url "postgresql://giapha:<POSTGRES_PASSWORD>@db:5432/giapha_drill" --yes
$C exec db psql -U giapha -d giapha_drill -c "SELECT count(*) FROM persons"
$C exec db psql -U giapha -d giapha -c "DROP DATABASE giapha_drill"
```

**Khôi phục thật** (mất dữ liệu sau thời điểm backup): dừng `backend worker frontend`, chạy lệnh restore như trên với `--target-url` trỏ vào database `giapha`, rồi khởi động lại.

Ảnh trên R2 không nằm trong backup database. R2 tự lưu nhiều bản sao; app không bao giờ xoá ảnh đã duyệt ngay (chỉ đánh dấu), nên rủi ro mất ảnh thấp.

## 6. Kiểm tra sau khi lên mạng

- [ ] `https://giapha.example.vn/login` mở được; `http://` tự chuyển sang `https://`.
- [ ] Ô Turnstile hiện ở trang đăng nhập.
- [ ] Đăng ký thử một tài khoản → nhận email xác thực thật → admin nhận email "có tài khoản chờ duyệt".
- [ ] Tài khoản → Bật thông báo → **Gửi thử** → thông báo hiện trên máy.
- [ ] Tải một ảnh lên → admin duyệt → ảnh hiện (kiểm tra CORS R2).
- [ ] `https://giapha.example.vn/api/docs` trả 404 (tài liệu API tắt ở production).
- [ ] `$B run` thành công và file xuất hiện trong bucket `giapha-backup`.
- [ ] Quét header tại https://securityheaders.com → hạng A trở lên.
- [ ] Chạy quét ZAP theo `docs/SECURITY.md`.

## 7. Chỉnh theo số người dùng cùng lúc

Đổi trong `.env.prod` rồi chạy lại lệnh `up -d` (không cần build lại):

| Biến | Ý nghĩa | Mặc định |
|---|---|---|
| `BACKEND_WORKERS` | Số tiến trình API. Mỗi tiến trình dùng tối đa khoảng 1 nhân CPU, ~100 MB RAM | 2 |
| `FRONTEND_WORKERS` | Số tiến trình Next.js. Mỗi tiến trình dùng khoảng 1 nhân CPU, 150–300 MB RAM | 1 |
| `MEDIA_CONCURRENCY` | Số ảnh worker xử lý cùng lúc | 2 |
| `WORKER_MEMORY` | RAM tối đa của worker. Tính 200 MB + 450 MB cho mỗi ảnh cùng lúc | 1500m |
| `DB_POOL_SIZE` | Số kết nối database của mỗi tiến trình API/worker | 10 |

Giữ `(BACKEND_WORKERS + 1) × DB_POOL_SIZE` dưới 90, vì Postgres nhận tối đa 100 kết nối.

**Gợi ý theo máy:**

| Máy chủ | `BACKEND_WORKERS` | `FRONTEND_WORKERS` | `MEDIA_CONCURRENCY` | `WORKER_MEMORY` |
|---|---|---|---|---|
| 2 vCPU, 4 GB | 2 | 1 | 1 | 1g |
| 4 vCPU, 8 GB | 3 | 2 | 2 | 1500m |
| 8 vCPU, 16 GB | 5 | 3 | 2 | 1500m |

**Số đo thực tế** (2026-12-22, laptop i5-12450H 6 nhân / 12 luồng, máy tạo tải chạy chung trên đó, cây 75 người, trang chủ / cây / danh sách trộn đều):

| API + frontend | Tối đa | 300 người, mỗi người ~8 giây mở một trang |
|---|---|---|
| 2 + 1 | ~49 trang/giây | 95% trang dưới 0,42 giây |
| 4 + 2 | ~62 trang/giây | 95% trang dưới 0,23 giây |
| 6 + 4 | ~68 trang/giây (hết CPU của máy đo) | — |

- 1.000 người bấm **liên tục** như trên cần ~125 trang/giây: vượt sức máy đo, đa số phải chờ trên 8 giây. Muốn đạt mức này cần máy nhiều nhân hơn hẳn; hãy đo lại trên máy thật.
- 1.000 người đang **mở web** nhưng đọc 30–60 giây mỗi trang chỉ cần khoảng 17–33 trang/giây.
- VPS thường có nhân chậm hơn laptop này, nên coi các số trên là mức lạc quan.

**Đừng làm:**
- Đừng tăng số container `frontend` (`--scale`): khi đo với proxy viết bằng Go, mọi khách đều dồn vào một container. Tăng `FRONTEND_WORKERS`.
- Đừng chạy hai container `worker`: việc dọn file chưa tính tới chuyện chạy song song. Tăng `MEDIA_CONCURRENCY`.
