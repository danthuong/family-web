# Checkpoint — 2026-12-12

## Đã xong
- Giai đoạn 0: nền tảng, đăng nhập, bảo mật, duyệt tài khoản (commit 8b90136).
- Giai đoạn 1–2: hồ sơ, cây gia phả, đề xuất & duyệt, thông báo, nhật ký (commit 9d6e011).
- Giai đoạn 3 (commit này):
  - 2FA (TOTP) bắt buộc cho admin: đăng nhập 2 bước, mã khôi phục, chống dùng lại mã,
    secret mã hoá bằng khoá dẫn xuất từ SECRET_KEY, lệnh `uv run python -m app.cli reset-2fa --email ...`.
  - Mời qua email (/accept-invite), gắn tài khoản ↔ hồ sơ, cấp/thu quyền admin (nhập lại mật khẩu,
    luôn còn ít nhất 1 admin), admin đặt lại 2FA cho người khác.
  - Gộp hồ sơ trùng (đề xuất `person_merge`) + trang "Hồ sơ đã xoá" để khôi phục.
  - Backend: 56 test pass. Frontend: lint, typecheck, build sạch.

## Chưa kiểm tra / còn dở
- Chưa chạy thử giai đoạn 3 trên trình duyệt (luồng bật 2FA, mời, gộp, khôi phục).
  Kịch bản thử ở scratchpad đã mất; viết lại bằng Playwright với DB riêng `giapha_e2e`
  (backend cổng 8001, `next start` cổng 3001, build với BACKEND_URL=http://127.0.0.1:8001).
- Sau đó build lại frontend với BACKEND_URL mặc định (bản build `.next` hiện trỏ tới 8001;
  `next dev` không bị ảnh hưởng).

## Tiếp theo
- Giai đoạn 4: ảnh/tài liệu trên R2 (presigned PUT, worker xử lý ảnh, duyệt, thư viện, ảnh đại diện).
- Giai đoạn 5: lịch âm & ngày giỗ, cách xưng hô giữa hai người, xuất ảnh cây, backup,
  Dockerfile + compose production với cloudflared, rà soát bảo mật, Turnstile khi có domain.
