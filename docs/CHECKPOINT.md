# Checkpoint — 2026-12-13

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

## Đang làm — giai đoạn 4 (ảnh/tài liệu)
- Đã có `services/storage.py` (R2 hoặc thư mục local `.media-dev` khi dev) — chưa nối vào API (0b71cc8).
- Còn: router dev-media, `services/media.py` (Pillow: mã hoá lại, bỏ EXIF, thumbnail; kiểm PDF),
  API upload-url/finalize/list/detail, `/api/media/{id}/thumb|file` (302, cache private 300s),
  request kind `media_upload`/`media_update` (+ migration), duyệt/từ chối, worker dọn file chờ,
  avatar_url; frontend: thư viện ảnh, tải lên, album trong hồ sơ, ảnh bìa bản tin (cover_media_id).

## Sau đó — giai đoạn 5
- Lịch âm & ngày giỗ, cách xưng hô, xuất ảnh cây, backup, Dockerfile + cloudflared,
  rà soát bảo mật, Turnstile khi có domain.
