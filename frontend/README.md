# Frontend — Next.js 16

Xem hướng dẫn chạy ở [README gốc](../README.md).

- `src/proxy.ts`: CSP có nonce cho mọi trang; chưa có cookie phiên thì chuyển về `/login`.
- `src/lib/api/`: client sinh từ OpenAPI của backend (`npm run gen:api`). `client.ts` cho trình duyệt, `server.ts` cho Server Component.
- `src/lib/session.ts`: `requireMember()` dùng trong layout khu vực thành viên.
- Quyền thật sự luôn do backend kiểm tra; frontend chỉ chuyển hướng cho tiện.
