# Bảo mật — hiện trạng & việc cần làm

Đối chiếu với mục 10 của `docs/PLAN.md`. Cập nhật lần cuối: 22/12/2026.

✅ đã làm và có test/đã chạy thử · 🟡 làm một phần · ⬜ chưa làm · ☁️ cấu hình lúc deploy (xem `docs/DEPLOY.md`)

## Hạ tầng & chống quét
| | Biện pháp | Ở đâu |
|---|---|---|
| ✅ | Máy chủ không mở cổng nào; vào qua Cloudflare Tunnel | `docker-compose.prod.yml` |
| ✅ | Postgres/backend chỉ trong mạng nội bộ docker | compose (không có `ports`) |
| ✅ | Container chạy user thường, filesystem chỉ đọc, bỏ mọi capability, `no-new-privileges` | compose, Dockerfile |
| ✅ | Tắt `/api/docs`, `/api/openapi.json` ở production; không lộ header `server`/`x-powered-by` | `main.py`, `next.config.ts` |
| ✅ | Chỉ tin IP do Cloudflare ghi (`cf-connecting-ip`); khởi động lỗi nếu cấu hình sai | `core/config.py` |
| ✅ | Không chế độ khách: chưa đăng nhập chỉ thấy trang đăng nhập; tài khoản mới phải xác thực email **và** admin duyệt | `deps.py`, `proxy.ts` |
| ✅ | Chống cào dữ liệu: giới hạn đọc theo tài khoản, quá ngưỡng thì tự khoá + báo admin | `deps.read_quota` |
| ✅ | `noindex` (meta + header), ID là UUID ngẫu nhiên | `layout.tsx`, models |
| ✅ | Cloudflare Turnstile ở đăng ký / đăng nhập / quên mật khẩu (bật bằng biến môi trường) | `services/turnstile.py`, `components/auth/Turnstile.tsx` |
| ☁️ | WAF, Bot Fight Mode, chặn đường dẫn dò quét, rate limit ở biên | Cloudflare dashboard |

## Xác thực & phiên
| | Biện pháp |
|---|---|
| ✅ | Argon2id; tối thiểu 10 ký tự; chặn mật khẩu phổ biến |
| ✅ | Khoá tài khoản tăng dần khi sai nhiều lần + email cảnh báo; giới hạn theo IP. Đoán song song vẫn đếm đúng từng lượt |
| ✅ | Không lộ email đã đăng ký (đăng ký / quên mật khẩu luôn trả cùng thông báo) |
| ✅ | Token email: ngẫu nhiên, chỉ lưu hash, dùng một lần, hết hạn nhanh |
| ✅ | Cookie phiên `__Host-`, `HttpOnly`, `Secure`, `SameSite=Lax`; hết hạn sau 30 ngày không vào; hạn tối đa 365 ngày (admin 90 ngày); đổi mật khẩu thu hồi mọi phiên khác và ngừng thông báo đẩy trên các máy đó |
| ✅ | Admin bắt buộc 2FA (TOTP), secret mã hoá khi lưu, mã khôi phục dùng một lần |
| 🟡 | Nhập lại mật khẩu cho thao tác nhạy cảm: **có** ở cấp/thu quyền admin, tắt 2FA người khác, bật/tắt 2FA của mình. Xoá/gộp hồ sơ đi qua luồng đề xuất–duyệt có nhật ký, chưa hỏi lại mật khẩu |
| 🟡 | Email thông báo: có khi đổi mật khẩu, bị khoá, bị tự động tạm khoá. **Chưa có** email "đăng nhập từ thiết bị mới" |

## Phân quyền
| | Biện pháp |
|---|---|
| ✅ | Mặc định từ chối: mọi API cần member đã duyệt, trừ nhóm `/api/auth/*`; `/api/admin/*` cần admin. Test CI quét **toàn bộ route** (`tests/test_security.py`) |
| ✅ | Chống IDOR: member chỉ rút/sửa đề xuất của mình; ảnh chỉ người tải lên hoặc admin thấy khi chưa duyệt |
| ✅ | Không thể gỡ admin cuối cùng; đổi quyền báo cho mọi admin |

## Chống can thiệp qua web
| | Biện pháp |
|---|---|
| ✅ | CSRF: kiểm tra `Origin`/`Sec-Fetch-Site` + header bắt buộc trên mọi request ghi |
| ✅ | CSP có nonce + `strict-dynamic` (chặn cả `eval` — đã thử bằng trình duyệt), `frame-ancestors 'none'`, HSTS preload, nosniff, Referrer-Policy, Permissions-Policy |
| ✅ | Bình luận là chữ thuần, giới hạn 20 lượt / 10 phút; chỉ người viết sửa được, admin xoá được và có ghi nhật ký |
| ✅ | Thông báo đẩy: nội dung mã hoá đầu cuối; chỉ gửi tới máy chủ của Google/Apple/Mozilla/Microsoft, không theo chuyển hướng (chống SSRF); đăng xuất là ngừng nhận (`services/push.py`) |
| ✅ | Markdown không render HTML; React tự escape |
| ✅ | Chỉ truy vấn tham số hoá (ruff `S608`); Pydantic chặt, không nhận trường lạ; giới hạn kích thước body |
| ✅ | Ký tự NUL / Unicode hỏng bị từ chối ở mọi body (`StrictModel`) và URL (`NulByteMiddleware`); `%` `_` trong ô tìm kiếm được escape; lỗi 422 không lặp lại dữ liệu đã gửi. Test tấn công từng ô nhập: `backend/tests/test_injection.py` |
| ✅ | Upload: URL ký có hạn 5 phút, khoá loại/dung lượng; worker **encode lại** ảnh (xoá GPS/EXIF) trong container giới hạn RAM; chưa xử lý xong thì không ai xem được, PDF có mã chạy tự động bị từ chối; vùng cách ly trước khi duyệt; bucket private, xem qua link ký vài phút |
| ✅ | Chống gửi trùng: `Idempotency-Key` cho tạo đề xuất/bản tin/upload; chặn đề xuất y hệt đang chờ |

## Dữ liệu & bí mật
| | Biện pháp |
|---|---|
| ✅ | Bí mật chỉ trong `.env*` (gitignore), CI quét secret (gitleaks) |
| ✅ | Database: app dùng user `giapha_app` không phải chủ bảng — không DDL, **không UPDATE/DELETE/TRUNCATE `audit_log`**, không tắt được trigger (đã thử trên bản production chạy local) |
| ✅ | `audit_log` có trigger chặn sửa/xoá, ghi ai/lúc nào/IP/trước–sau |
| ✅ | Backup hằng đêm, AES-256-GCM, bucket + token riêng, tự kiểm tra đọc lại; đã diễn tập khôi phục (số dòng khớp) |
| ☁️ | Lifecycle 30 ngày trên bucket backup; diễn tập khôi phục mỗi 3 tháng |
| 🟡 | Token R2 chỉ một bucket: ☁️ cấu hình khi tạo token |

## Giám sát & quy trình
| | Biện pháp |
|---|---|
| ✅ | CI: ruff (gồm bộ luật bảo mật `S`), pytest, pip-audit (đúng bản khoá trong `uv.lock`), npm audit, ESLint, build, gitleaks |
| ✅ | Quét thư viện ngày 13/12/2026: **0 lỗ hổng đã biết** (Python và npm) |
| ⬜ | Theo dõi lỗi (Sentry hoặc tương đương) — cần chọn dịch vụ |
| ⬜ | Dependabot/Renovate tự cập nhật thư viện (bật trong GitHub khi đẩy repo lên) |
| ⬜ | Quét OWASP ZAP trên bản chạy thật (hướng dẫn dưới) |

## Quét OWASP ZAP (sau khi deploy)

Quét thụ động, không phá dữ liệu — chạy từ máy cá nhân:

```bash
docker run --rm -t ghcr.io/zaproxy/zaproxy:stable zap-baseline.py -t https://giapha.example.vn -I
```

Kết quả mong đợi: chỉ có cảnh báo mức *Informational*/*Low* (ví dụ `style-src 'unsafe-inline'` — cần cho thư viện vẽ cây, script vẫn bị khoá chặt). Mọi cảnh báo *Medium*/*High* cần xem lại.
Không chạy `zap-full-scan` (quét chủ động) vào bản thật đang có dữ liệu; nếu cần, chạy vào một bản sao.

## Khi nghi bị xâm nhập

1. **Khoá cửa**: Cloudflare → *Security → Settings → Under Attack Mode*; nếu cần, tạm dừng `frontend` (`docker compose ... stop frontend`).
2. **Thu hồi**: đổi `SECRET_KEY` (mọi phiên bị đăng xuất), đổi token R2, `POSTGRES_PASSWORD`, `APP_DB_PASSWORD`, mật khẩu SMTP. Tắt 2FA và buộc đặt lại mật khẩu cho tài khoản nghi ngờ (`python -m app.cli reset-2fa --email ...`).
3. **Truy vết**: trang Quản trị → Nhật ký (ai sửa gì, IP nào); `docker compose ... logs backend`; Cloudflare → *Security → Events*.
4. **Khôi phục**: hồ sơ bị sửa/xoá khôi phục được từ nhật ký (Quản trị → Đã xoá); nặng hơn thì khôi phục backup (`docs/DEPLOY.md` mục 5).
5. Báo cho các admin khác và thành viên nếu dữ liệu cá nhân (SĐT, địa chỉ) có thể đã lộ.
