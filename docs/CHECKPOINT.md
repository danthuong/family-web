# Checkpoint — 2026-12-19 (sau giai đoạn 5 + nghiệp vụ)

Cả 6 giai đoạn trong `docs/PLAN.md` đã xong. Việc còn lại là **deploy** (theo `docs/DEPLOY.md`) và vài mục ⬜ trong `docs/SECURITY.md`.

## Các mốc
- Giai đoạn 0: nền tảng, đăng nhập, bảo mật, duyệt tài khoản (8b90136).
- Giai đoạn 1–2: hồ sơ, cây, đề xuất & duyệt, thông báo, nhật ký (9d6e011).
- Giai đoạn 3: 2FA admin, mời qua email, gắn tài khoản ↔ hồ sơ, quyền admin, gộp/khôi phục (83906ca, 009a72f).
- Giao diện mới, Sáng/Tối, Bản tin (d07ccb3). Giai đoạn 4: ảnh & tài liệu trên R2 (54d6b03).
- Chống gửi trùng (Idempotency-Key), gợi ý người trùng tên (1370fa7).
- Giai đoạn 5:
  - Lịch âm, ngày giỗ, xưng hô — backend (75aa0b8), giao diện /events, /relationship (e24bf2b).
  - In phả ký /tree/print (24c1cf1).
  - Backup `app.backup`, Dockerfile, `docker-compose.prod.yml`, user DB giới hạn quyền, Turnstile,
    docs DEPLOY/SECURITY (0fc33bd).
- Giao diện: nền cây theo zoom (bản đồ VN 34 tỉnh → Hải Phòng → nhà thờ họ), thẻ người mới (3d6281e).
- Nghiệp vụ (nhánh `nghiep-vu`, đã merge vào `main`):
  - Chuẩn hoá dữ liệu nhập ở backend (`core/normalize.py`), ô chọn ở frontend; lệnh `normalize-data [--apply]`.
  - Người "Chưa rõ tên" (`persons.is_placeholder`): thêm cháu/chắt khi thiếu đời giữa (`descendant_of`, hoặc
    `parent_child` có `gap` khi nối người đã có); gợi ý điền/gộp vào người chưa rõ tên.
  - Nhánh chờ nối (`unattached`, trang /people/unattached); thêm cha/mẹ cho đầu nhánh không dời đời cả cây.
  - Tự nhận hồ sơ (`account_link`, cờ `link_me`); sửa & gửi lại đề xuất bị từ chối (`resubmitted_from_id`).
  - Xưng hô: ghi chú khi tính qua người chưa rõ tên / chưa rõ thứ bậc / nhánh chưa nối; cây xếp anh chị bên
    trái theo cùng quy tắc với `kinship.senior()`.

## Trạng thái kiểm thử
- Backend 128 test pass; ruff sạch. Frontend tsc/eslint/build sạch. pip-audit + npm audit: 0 lỗ hổng.
- Đã chạy thử trên trình duyệt (Playwright, DB `giapha_e2e`): lịch giỗ, xưng hô, in phả ký → PDF, Turnstile (khoá test của Cloudflare).
- Đã chạy nguyên bộ production local (không cloudflared): migrate, backend, worker, frontend, backup;
  user `giapha_app` bị chặn sửa/xoá audit_log, tạo/xoá bảng.
- Đã diễn tập backup → khôi phục vào DB trống: số dòng khớp.

## Ghi chú kỹ thuật
- Lịch âm: thuật toán Hồ Ngọc Đức, múi giờ +7 (`services/lunar.py`). Giỗ lần thứ N tính theo năm âm.
- Xưng hô: tổ tiên chung gần nhất, vai vế theo nhánh (birth_order rồi năm sinh), cách gọi miền Bắc (`services/kinship.py`).
  Chỉ suy ra qua tối đa một lớp hôn nhân.
- Tên tháng âm: chỉ Giêng/Chạp dùng chữ, còn lại dùng số (tránh "tháng Một" bị đọc nhầm thành tháng 1).
- Host có pg_dump 16, server 17 → khi thử backup local dùng `BACKUP_PG_BIN_DIR` trỏ tới wrapper chạy `postgres:17-alpine`.
  Image backend đã cài sẵn postgresql-client-17.
- Docker trên máy dev không có BuildKit → Dockerfile không dùng `--mount=type=cache`.

## Việc còn lại (chờ quyết định của chủ dự án)
- Chọn máy chủ + domain, rồi làm theo `docs/DEPLOY.md` (thêm domain vào CORS R2, tạo bucket backup, Tunnel, Turnstile, Resend).
- Sentry (hoặc tương đương), Dependabot, email "đăng nhập từ thiết bị mới", quét ZAP sau deploy.
