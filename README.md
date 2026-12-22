# Gia phả dòng họ

Web gia phả cho một dòng họ: cây gia phả, hồ sơ thành viên, đề xuất & duyệt thông tin.
Chỉ member đã xác thực email và được admin duyệt mới truy cập được.
Thiết kế và lộ trình: [docs/PLAN.md](docs/PLAN.md).

| Thư mục | Nội dung |
|---|---|
| `frontend/` | Next.js 16 (giao diện) |
| `backend/` | FastAPI + SQLAlchemy 2 + Alembic (API, quản lý bằng `uv`) |

## Chạy môi trường dev

```bash
cp .env.example .env          # rồi điền SECRET_KEY (lệnh tạo có trong file)
docker compose up -d          # Postgres: 127.0.0.1:5434 · Mailpit (xem email thử): http://localhost:8025

# Backend — 3 terminal
cd backend
uv sync
uv run alembic upgrade head
uv run python -m app.cli create-admin                     # tạo tài khoản admin đầu tiên
uv run uvicorn app.main:app --app-dir src --reload --port 8000 --no-server-header
uv run python -m app.worker                               # gửi email, thông báo đẩy, xử lý ảnh (không chạy thì ảnh kẹt ở "Đang xử lý")

# Frontend
cd frontend
npm install
npm run dev                   # http://localhost:3000
```

Thông báo đẩy: tạo khoá bằng `uv run python -m app.cli new-push-key`, dán vào `.env`, khởi động lại backend + worker,
rồi vào **Tài khoản → Thông báo trên thiết bị** để bật. Chỉ chạy ở `http://localhost` hoặc `https://`.

Tài liệu API (chỉ ở dev): http://localhost:3000/api/docs

## Kiểm tra

```bash
cd backend && uv run ruff check src tests alembic && uv run pytest     # test dùng DB giapha_test
cd frontend && npm run lint && npm run build && npm run typecheck
```

Đổi API backend xong thì sinh lại kiểu TypeScript: `cd frontend && npm run gen:api`.

Thay đổi model database: `cd backend && uv run alembic revision --autogenerate -m "mô tả"`, đọc lại file sinh ra rồi `uv run alembic upgrade head`.

## Cloudflare R2 (lưu ảnh)

1. Tạo bucket `giapha-media`. **Không** bật public access, r2.dev hay custom domain.
2. Bucket → Settings → CORS policy (thêm domain thật khi deploy):
   ```json
   [{"AllowedOrigins":["http://localhost:3000"],"AllowedMethods":["GET","PUT","HEAD"],"AllowedHeaders":["content-type"],"ExposeHeaders":["ETag"],"MaxAgeSeconds":3600}]
   ```
3. Tạo API token: **Object Read & Write**, **chỉ áp dụng cho bucket `giapha-media`**, không lọc IP.
4. Điền `R2_ACCOUNT_ID`, `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY` vào `.env`.

## Production

- Đưa lên mạng (Docker + Cloudflare Tunnel, không mở cổng): [docs/DEPLOY.md](docs/DEPLOY.md).
- Bảo mật — hiện trạng, quét ZAP, xử lý sự cố: [docs/SECURITY.md](docs/SECURITY.md).
- Backup: `uv run python -m app.backup --help` (mã hoá AES-256-GCM, bucket R2 riêng).
