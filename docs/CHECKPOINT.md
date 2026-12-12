# Checkpoint — 2026-12-13 (cập nhật sau giai đoạn 4)

## Đã xong
- Giai đoạn 0: nền tảng, đăng nhập, bảo mật, duyệt tài khoản (8b90136).
- Giai đoạn 1–2: hồ sơ, cây gia phả, đề xuất & duyệt, thông báo, nhật ký (9d6e011).
- Giai đoạn 3: 2FA admin, mời qua email, gắn tài khoản ↔ hồ sơ, cấp/thu quyền admin,
  gộp & khôi phục hồ sơ (83906ca, sửa sau khi thử trình duyệt: 009a72f).
- Cây gia phả vẽ lại (a5fba3b).
- Giao diện mới + chế độ Sáng/Tối/Tự động + cỡ chữ + mục Bản tin (d07ccb3):
  thành viên gửi đề xuất `post_create`, admin đăng trực tiếp/nháp/ghim. Migration `3b4d2b7376eb`.
- Backend: 59 test pass. Đã thử trên trình duyệt (Playwright, DB `giapha_e2e`) cả giai đoạn 3,
  giao diện sáng/tối/mobile và luồng đề xuất → duyệt bản tin.

## Giai đoạn 4 — ảnh & tài liệu (xong)
- Tải lên: xin URL ký → trình duyệt PUT thẳng vào R2 (dev/test: kho local `/api/dev-media`, ký HMAC)
  → `finalize`: Pillow mã hoá lại WebP (bỏ EXIF/GPS), thumbnail 480px; PDF kiểm tra và chặn JS/file nhúng.
- Xem: `/api/media/{id}/thumb|file` kiểm quyền rồi 302 tới URL ký ngắn hạn. PENDING chỉ người tải + admin xem.
- Đề xuất `media_upload` (chú thích, người trong ảnh, năm, ảnh đại diện), bản tin có ảnh bìa + đính kèm
  (`post_media`), đặt ảnh đại diện qua `person_update`. Cảnh báo ảnh trùng (băm nội dung gốc).
- Admin sửa/gỡ ảnh. Worker dọn file tải dở / bị từ chối / bỏ quên.
- Trang: /media (thư viện), /media/new, /media/[id], album trong hồ sơ, bản tin có ảnh.
- CORS của bucket đã cho phép http://localhost:3000 (đã kiểm tra upload thật). Khi deploy: thêm domain thật vào AllowedOrigins.

## Sau đó — giai đoạn 5
- Lịch âm & ngày giỗ, cách xưng hô, xuất ảnh cây, backup, Dockerfile + cloudflared,
  rà soát bảo mật, Turnstile khi có domain.
