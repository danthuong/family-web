#!/bin/sh
# Chạy MỘT LẦN khi Postgres khởi tạo volume mới (docker-entrypoint-initdb.d).
# - giapha (POSTGRES_USER): chủ sở hữu bảng, chỉ dùng cho migration / khôi phục backup.
# - giapha_app: user của backend/worker/backup — chỉ đọc/ghi dữ liệu, không DDL, không sửa/xoá audit_log
#   (không phải chủ bảng nên cũng không tắt được trigger bảo vệ audit_log).
set -eu
: "${APP_DB_PASSWORD:?Thiếu APP_DB_PASSWORD}"
psql -v ON_ERROR_STOP=1 --username "$POSTGRES_USER" --dbname "$POSTGRES_DB" -v app_pw="$APP_DB_PASSWORD" <<'EOSQL'
CREATE ROLE giapha_app LOGIN PASSWORD :'app_pw' NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION;
REVOKE ALL ON DATABASE giapha FROM PUBLIC;
GRANT CONNECT ON DATABASE giapha TO giapha_app;
REVOKE CREATE ON SCHEMA public FROM PUBLIC;
GRANT USAGE ON SCHEMA public TO giapha_app;
-- Bảng/sequence do migration (user giapha) tạo về sau tự cấp quyền cho app.
ALTER DEFAULT PRIVILEGES FOR ROLE giapha IN SCHEMA public GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO giapha_app;
ALTER DEFAULT PRIVILEGES FOR ROLE giapha IN SCHEMA public GRANT USAGE, SELECT ON SEQUENCES TO giapha_app;
EOSQL
