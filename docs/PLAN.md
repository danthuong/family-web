# Kế hoạch & Thiết kế — Web Gia Phả Dòng Họ

> Trạng thái: **ĐÃ DUYỆT (v3)** — 2026-12-12. Giai đoạn 0 xong phần chính (xem mục 12).

---

## 1. Mục tiêu & các quyết định đã chốt

- Web riêng cho **một dòng họ duy nhất**: giới thiệu dòng họ, **cây gia phả tương tác**, hồ sơ từng người, ảnh và tư liệu.
- **Ghi cả dòng nam và dòng nữ**: con của con gái cũng nằm trong cây.
- **Không có chế độ khách.** Toàn bộ web chỉ dành cho **member đã xác thực email và được admin duyệt**. Người chưa đăng nhập chỉ thấy các trang đăng nhập/đăng ký. Mục đích: bot không cào được dữ liệu gia đình.
- **Member** xem toàn bộ cây, hồ sơ (kể cả SĐT, địa chỉ), ảnh, và **đề xuất** thay đổi. **Admin** duyệt.
- **Một admin duyệt là đủ**. Mọi lần duyệt đều ghi lại ai duyệt, lúc nào, và **báo cho các admin khác**.
- Đăng nhập bằng **email + mật khẩu**, có **xác thực email** và **quên mật khẩu**. Tài khoản phải được admin duyệt mới thành member.
- **Chưa có dữ liệu sẵn**: dữ liệu sẽ do member đề xuất dần. Vì vậy phần **chống trùng người và phát hiện xung đột nhánh** phải làm kỹ (mục 7).
- **Quy mô chưa rõ, có thể vài chục đời** → thiết kế để mở rộng được, nhắm tới **≥100.000 người** mà không phải đổi kiến trúc (mục 8).
- **Bảo mật** là yêu cầu chính: chống bị quét, chống bị can thiệp (mục 10).
- Hosting quyết định sau. Kiến trúc dưới đây không phụ thuộc nhà cung cấp.

## 2. Kiến trúc

Vì dùng **Alembic** (công cụ migration của SQLAlchemy, viết bằng Python) nên backend là một **API Python riêng**. Next.js chỉ lo giao diện.

```
                 ┌──────────────── Cloudflare (WAF, chống bot, rate limit, ẩn IP gốc) ────────────────┐
 Trình duyệt ───►│                                                                                    │
                 └──────────────┬─────────────────────────────────────────────────────────────────────┘
                                │ HTTPS
                     ┌──────────▼──────────┐   /api/* (rewrite, cùng domain → cookie first-party)
                     │  Next.js (frontend) │──────────────────────┐
                     │  SSR + giao diện    │                      │ mạng nội bộ
                     └─────────────────────┘           ┌──────────▼──────────┐
                                                       │  FastAPI (backend)  │──► SMTP (email)
                                                       │  + worker nền       │
                                                       └───┬────────────┬────┘
                                                           │            │ ký presigned URL
                                                 ┌─────────▼───┐   ┌────▼──────────────┐
                                                 │ PostgreSQL  │   │ Cloudflare R2     │
                                                 │ (không mở   │   │ (bucket private)  │
                                                 │  ra ngoài)  │   └────▲──────────────┘
                                                 └─────────────┘        │ upload/xem ảnh bằng URL ký sẵn
                                                                  Trình duyệt
```

| Lớp | Lựa chọn | Ghi chú |
|---|---|---|
| Frontend | **Next.js 16** (App Router), Tailwind 4, shadcn/ui | Đã init ở `frontend/` |
| Gọi API | Client TypeScript **sinh tự động từ OpenAPI** của FastAPI (`openapi-typescript` + `openapi-fetch`) | Kiểu dữ liệu frontend luôn khớp backend |
| Form | react-hook-form + Zod | Backend vẫn là nơi validate chính |
| Cây gia phả | **@xyflow/react** (React Flow) + **d3-flextree** để tính layout | Chỉ vẽ phần đang nhìn thấy |
| Backend | **FastAPI** + Pydantic v2 | Đã init ở `backend/` (dùng uv) |
| ORM | **SQLAlchemy 2.0 (async)** + **asyncpg** | |
| Migration | **Alembic** | Đã cấu hình, đọc `DATABASE_URL` từ `.env` |
| Database | **PostgreSQL 17** + extension `pg_trgm`, `unaccent` | Tìm tên không dấu, so khớp tên gần giống |
| Mật khẩu | **Argon2id** (`pwdlib`) | |
| Phiên đăng nhập | Session token ngẫu nhiên, lưu **dạng hash** trong DB, gửi qua cookie `HttpOnly; Secure; SameSite=Lax` | Không dùng JWT, để thu hồi phiên ngay lập tức được |
| Ảnh | Cloudflare R2 qua `boto3` (presigned URL) | |
| Email | SMTP (`aiosmtplib`) + template Jinja2 | Local dùng **Mailpit**; production dùng Resend/SES qua SMTP |
| Việc chạy nền | Bảng `jobs` trong Postgres + worker (`SELECT … FOR UPDATE SKIP LOCKED`) | Gửi email, xử lý ảnh, dọn dẹp. Không cần thêm Redis. |

## 3. Vai trò & phân quyền

| Hành động | Chưa đăng nhập | Đã đăng ký, chưa xác thực email / chưa được duyệt | Member | Admin |
|---|:-:|:-:|:-:|:-:|
| Trang đăng nhập, đăng ký, quên mật khẩu | ✓ | ✓ | ✓ | ✓ |
| Màn hình "Đang chờ duyệt" (khai "tôi là ai") | | ✓ | | |
| Xem trang chủ, cây gia phả, hồ sơ đầy đủ (kể cả SĐT, địa chỉ), ảnh | | | ✓ | ✓ |
| Gửi đề xuất thêm/sửa người, quan hệ; tải ảnh lên | | | ✓ | ✓ |
| Xem và rút lại đề xuất của mình | | | ✓ | ✓ |
| Duyệt / từ chối đề xuất | | | | ✓ |
| Duyệt tài khoản, gắn tài khoản với người trong cây | | | | ✓ |
| Gộp hai hồ sơ bị trùng | | | | ✓ |
| Cấp / thu quyền admin | | | | ✓ |

- Tài khoản chưa xác thực email hoặc chưa được duyệt **không gọi được bất kỳ API dữ liệu nào**: không xem được cây, hồ sơ hay ảnh.

- **Thay đổi của admin cũng đi qua bảng đề xuất** nhưng được tự duyệt ngay. Nhờ vậy mọi thay đổi chung **một lịch sử**, và các admin khác đều được báo.
- Mỗi lần duyệt, từ chối, tự duyệt, đổi quyền hay gộp hồ sơ đều tạo **thông báo trong app cho tất cả admin khác**, kèm email tổng hợp hằng ngày (admin tắt được).
- Không thể gỡ quyền admin cuối cùng. Cấp quyền admin phải nhập lại mật khẩu (xem 10.3).

## 4. Thiết kế giao diện

### 4.1 Phong cách
- Tông **truyền thống, trang nhã**: nền giấy kem `#FBF7EF`, đỏ son `#9E2A2B` làm màu nhấn, nâu gỗ cho đường nối, vàng đồng cho các đời tổ.
- Tiêu đề dùng font serif hỗ trợ tiếng Việt (Noto Serif / Lora), nội dung dùng **Be Vietnam Pro**.
- **Chữ to, tương phản cao, nút rõ ràng**, vì nhiều người dùng là người lớn tuổi. Ưu tiên dùng tốt trên điện thoại. Có chế độ tối.

### 4.2 Cây gia phả

Cây có cả dòng nam và dòng nữ, nên hậu duệ tính từ Thủy tổ vẫn là một cây: mỗi người có một cha hoặc mẹ thuộc họ. Dâu và rể (người ngoài họ) được **gắn vào thẻ cặp** của người trong họ.

```
                ┌───────────────────────────────────┐
     Đời 1      │ [ảnh] Nguyễn Văn A  ♥  Trần Thị B │   thẻ cặp: người trong họ + vợ/chồng
                │       1890–1960        1895–1970  │
                └────────────────┬──────────────────┘
          ┌──────────────────────┼──────────────────────┐
     Đời 2│                      │                      │
   ┌──────┴───────┐      ┌───────┴────────┐      ┌──────┴────────┐
   │ Nguyễn Văn C │      │ Nguyễn Thị D   │      │ Nguyễn Văn E  │
   │ ♥ Lê Thị F   │      │ ♥ Phạm Văn G   │      │ ♥ Vợ 1, Vợ 2  │
   └──────┬───────┘      └───────┬────────┘      └───────────────┘
         ...              con của D và G (vẫn trong cây)        [+12 hậu duệ đang ẩn]
```

- Thẻ hiển thị ảnh, tên, năm sinh–mất, đời thứ; người đã mất có dấu hiệu nhẹ. Có nhiều vợ/chồng thì hiện theo thứ tự.
- **Tải dần theo nhánh**: ban đầu chỉ hiện vài đời quanh người đang xem. Mỗi thẻ có nút **[+N hậu duệ]** để mở tiếp.
- **"Xem từ người này"**: đổi gốc cây sang một người bất kỳ, xem hậu duệ hoặc chuyển sang **cây tổ tiên**.
- **"Tôi ở đâu?"**: member đã được gắn với một người trong cây có thể nhảy tới vị trí của mình, đường đi từ Thủy tổ được tô sáng.
- **"Quan hệ giữa hai người"**: chọn hai người, hiển thị đường nối và cách xưng hô (giai đoạn sau).
- Tìm tên không cần gõ dấu, lọc theo chi/phái và theo đời, có minimap và zoom.
- Lọc hiển thị: tất cả / chỉ dòng nam / chỉ dòng nữ.
- Hai người trong họ lấy nhau (hiếm) thì con được vẽ dưới một bên, bên kia nối bằng đường nét đứt.
- **Trên điện thoại**: vẫn kéo và zoom được, kèm chế độ **"Danh sách theo đời"** dạng accordion.

### 4.3 Các trang

| Route | Nội dung | Quyền |
|---|---|---|
| `/login`, `/register`, `/verify-email`, `/forgot-password`, `/reset-password` | Xác thực | Mọi người |
| `/pending` | "Tài khoản đang chờ duyệt" + khai "tôi là ai" | Đã đăng ký, chưa được duyệt |
| `/` | Trang chủ dòng họ: giới thiệu, nhà thờ họ, ngày giỗ sắp tới, ảnh mới | Member |
| `/tree` | Cây gia phả | Member |
| `/people`, `/people/[id]` | Danh sách, tìm kiếm; hồ sơ chi tiết | Member |
| `/events` | Lịch giỗ âm lịch, sự kiện họ | Member |
| `/media` | Thư viện ảnh, tư liệu | Member |
| `/people/[id]/propose` | Đề xuất sửa hồ sơ | Member |
| `/contribute/person` | Đề xuất thêm người (trình hướng dẫn nhiều bước, mục 7.1) | Member |
| `/me` | Tài khoản, đổi mật khẩu, các đề xuất của tôi | Member |
| `/admin/requests`, `/admin/requests/[id]` | Hàng chờ duyệt; so sánh trước/sau; **bảng cảnh báo** | Admin |
| `/admin/users` | Duyệt tài khoản, gắn người, phân quyền | Admin |
| `/admin/merge` | Gộp hồ sơ trùng | Admin |
| `/admin/activity` | Nhật ký: ai duyệt gì, lúc nào | Admin |
| `/admin/settings` | Thông tin dòng họ (tên, giới thiệu, nhà thờ họ, Thủy tổ) | Admin |

### 4.4 Hồ sơ một người

- **Cơ bản**: họ tên, tên thường gọi, tên húy, tên tự/thụy hiệu (tuỳ chọn), giới tính, ảnh đại diện.
- **Vị trí trong họ**: đời thứ (tự tính), chi/phái, con thứ mấy, thuộc họ hay là dâu/rể.
- **Ngày tháng**: ngày sinh, ngày mất. Cho phép chỉ ghi năm hoặc ghi "khoảng"; đánh dấu âm/dương lịch. **Ngày giỗ (âm lịch)** tự sinh vào lịch giỗ.
- **Nơi chốn**: nơi sinh, quê quán, nơi ở hiện tại, nơi an táng.
- **Liên lạc**: số điện thoại, email, địa chỉ.
- **Học vấn**: danh sách nhiều dòng — bậc học (Tiểu học → Tiến sĩ, khác), trường, chuyên ngành, từ năm–đến năm, ghi chú.
- **Các dòng mô tả**: danh sách nhiều dòng, mỗi dòng gồm **nhãn tuỳ chọn** và nội dung (ví dụ "Công tác: Giáo viên trường X 1980–2010", "Thành tích: …", "Ghi chú: …"). Kéo thả được để sắp xếp.
- **Tiểu sử**: một đoạn văn dài (markdown, không cho phép HTML).
- **Quan hệ**: cha mẹ, vợ/chồng, con cái, anh chị em (tự suy ra).
- **Ảnh**: album các ảnh có gắn tag người này.

## 5. Mô hình dữ liệu (PostgreSQL)

```
clan_settings          (một dòng duy nhất) name, intro_md, ancestral_hall_address, founder_person_id

users
  id uuid, email citext unique, password_hash, full_name
  email_verified_at
  role    enum('member','admin')                         default 'member'
  status  enum('pending','active','suspended','rejected') default 'pending'
  person_id → persons (unique, nullable)                 -- tài khoản này là ai trong cây
  claim_note text                                        -- "tôi là con ông X, đời 7"
  approved_by → users, approved_at
  failed_login_count, locked_until, last_login_at
  totp_secret_enc (admin, mã hoá), created_at

sessions               id, user_id, token_hash, created_at, last_seen_at, expires_at, ip, user_agent
auth_tokens            id, user_id, purpose enum('verify_email','reset_password','invite'),
                       token_hash, expires_at, used_at

branches               id, name, parent_branch_id, founder_person_id     -- chi / phái

persons
  id uuid, full_name, nickname, taboo_name, alt_names text[]
  name_normalized text   -- bỏ dấu, chữ thường → index GIN pg_trgm (tìm kiếm + dò trùng)
  gender enum('male','female','unknown')
  in_clan bool           -- true: người trong họ (huyết thống); false: dâu/rể
  generation int         -- đời thứ; người trong họ = đời cha/mẹ + 1, dâu/rể = đời của vợ/chồng
  branch_id → branches, birth_order int
  birth_y, birth_m, birth_d, birth_lunar, birth_approx
  death_y, death_m, death_d, death_lunar, death_approx
  is_living bool, memorial_lunar_m, memorial_lunar_d
  birth_place, hometown, residence, burial_place, occupation
  phone, email, address
  bio_md text, avatar_media_id → media
  version int            -- tăng mỗi lần sửa → phát hiện xung đột khi duyệt
  created_at, updated_at, deleted_at, merged_into_id → persons

person_education       id, person_id, level, school, major, from_y, to_y, note, sort_order
person_descriptions    id, person_id, label (nullable), content, sort_order

parent_child           parent_id, child_id, kind enum('biological','adopted','step'),
                       PK(parent_id, child_id), index (child_id)
unions                 id, partner_a_id, partner_b_id, ordinal, status enum('married','divorced','widowed'),
                       start_y, end_y

media                  id, r2_key, thumb_key, mime, size, width, height, caption, taken_y,
                       status enum('pending','approved','rejected'), uploaded_by, created_at
media_people           media_id, person_id

change_requests        -- TRUNG TÂM của luồng đề xuất & duyệt
  id, kind enum('person_create','person_update','person_delete',
                'relation_create','relation_delete','media_upload','person_merge')
  target_person_id → persons (nullable)
  payload jsonb          -- dữ liệu đề xuất, validate bằng Pydantic theo kind
  base_snapshot jsonb    -- trạng thái + version của các bản ghi liên quan lúc gửi
  issues jsonb           -- kết quả kiểm tra trùng/xung đột (mục 7), chạy lại khi admin mở
  submitter_note text    -- người gửi giải thích (bắt buộc nếu bỏ qua cảnh báo)
  status enum('pending','approved','rejected','withdrawn','superseded')
  submitted_by, submitted_at, reviewed_by, reviewed_at, review_note,
  acknowledged_issues jsonb   -- admin đã tick xác nhận từng cảnh báo

notifications          id, user_id, type, ref_type, ref_id, read_at, created_at
audit_log              id, actor_id, action, entity, entity_id, request_id, before jsonb, after jsonb,
                       ip, at        -- chỉ INSERT, không UPDATE/DELETE (mục 10)
jobs                   id, kind, payload, run_at, attempts, locked_at, done_at, error
```

## 6. Luồng nghiệp vụ

### 6.1 Đăng ký & tài khoản
1. Người dùng đăng ký bằng email và mật khẩu, có chống bot (Cloudflare Turnstile) → hệ thống gửi **email xác thực** (link hết hạn sau 24 giờ, dùng một lần).
2. Sau khi xác thực, tài khoản ở trạng thái `pending`. Người dùng khai "tôi là ai": chọn một người trong cây, hoặc ghi chú như "con ông X, đời 7".
3. Admin vào `/admin/users` để xác minh, rồi **duyệt và gắn với một người** (hoặc tạo hồ sơ mới cho họ). Người dùng nhận email báo đã được duyệt.
4. Admin cũng có thể **mời trước**: gửi email kèm link đăng ký đã gắn sẵn người trong cây; tài khoản kích hoạt ngay khi đăng ký.
5. **Quên mật khẩu**: dù email có tồn tại hay không, màn hình đều báo giống nhau. Link đặt lại hết hạn sau 30 phút, dùng một lần. Đặt lại xong thì **đăng xuất mọi phiên** đang mở và gửi email báo "mật khẩu vừa được đổi".

### 6.2 Đề xuất & duyệt
```
Member điền form ─► backend validate ─► chạy kiểm tra trùng/xung đột (mục 7)
   ├─ có LỖI CHẶN  → không cho gửi, chỉ rõ lý do
   ├─ có CẢNH BÁO  → hiện cho member; muốn gửi tiếp phải ghi lý do
   └─ ổn           → INSERT change_requests (pending, base_snapshot, issues)
                       └─► thông báo + email cho các admin

Admin mở đề xuất ─► chạy lại kiểm tra trên dữ liệu MỚI NHẤT
   ├─ so sánh trước/sau theo từng trường; chỗ nào dữ liệu gốc đã bị người khác sửa thì đánh dấu đỏ
   ├─ bảng cảnh báo: lỗi chặn phải xử lý xong; cảnh báo phải tick "đã kiểm tra"
   ├─ được chỉnh lại payload trước khi duyệt
   ├─ DUYỆT   → 1 transaction: kiểm tra version → áp dụng → audit_log → status='approved'
   │            → thông báo cho người gửi + TẤT CẢ admin khác ("Admin X đã duyệt …")
   └─ TỪ CHỐI → kèm lý do → báo người gửi + các admin khác
```
- Nếu có nhiều đề xuất chờ duyệt cho cùng một người, chúng được **liên kết với nhau và hiện cạnh nhau**. Duyệt một cái thì các cái còn lại được đánh dấu cần xem lại.
- Người gửi theo dõi trạng thái ở `/me`, và được rút lại đề xuất khi chưa duyệt.

### 6.3 Ảnh lên R2
```
Trình duyệt thu nhỏ ảnh (≤2048px) ─► xin presigned PUT (ký kèm Content-Type + Content-Length, ≤15MB, hết hạn 5 phút)
  ─► upload thẳng vào R2: quarantine/<uuid>
  ─► báo đã gửi xong (finalize) ─► job process_media ─► worker: kiểm tra magic bytes, ENCODE LẠI ảnh bằng
     Pillow (xoá EXIF/GPS, loại file ngụy trang), tạo thumbnail; trình duyệt hỏi tiến độ tới khi xong
  ─► tạo change_request(media_upload)
Admin duyệt ─► chuyển sang media/<uuid>.webp
Từ chối, hoặc quá 30 ngày chưa duyệt ─► job xoá
```
- Bucket **private**. Ảnh chỉ hiển thị qua **signed GET URL** hết hạn sau vài phút, và backend chỉ cấp URL cho member đã đăng nhập. Link ảnh bị chia sẻ ra ngoài sẽ nhanh chóng hết hạn.

## 7. Chống trùng người & phát hiện xung đột

Đây là phần quan trọng nhất vì toàn bộ dữ liệu sẽ do nhiều người đề xuất. Tất cả kiểm tra nằm trong một module `services/integrity.py`, trả về danh sách vấn đề dạng `{code, severity: error|warning|info, message, person_ids}`. Module được gọi **ba lần**: khi member điền form (hiện ngay), khi gửi, và **khi admin mở để duyệt** (trên dữ liệu mới nhất).

### 7.1 Form thêm người (trình hướng dẫn)
1. **Gắn vào cây trước**: chọn "là con của…" hoặc "là vợ/chồng của…" một người đã có trong cây. Đời thứ và chi được tự điền.
2. **Nhập tên và năm sinh** → hệ thống **tự tìm người có thể trùng** và hiện ngay bên cạnh: *"Có phải là người này không?"*, kèm ảnh, năm sinh, cha mẹ. Chọn "Đúng là người này" thì đề xuất chuyển thành bổ sung thông tin cho hồ sơ có sẵn.
3. Điền chi tiết → xem lại toàn bộ, kèm cảnh báo nếu có → gửi.

### 7.2 Dò trùng người (điểm tương đồng)
Tính trên cả **hồ sơ đã có** lẫn **đề xuất đang chờ duyệt** (để bắt trường hợp hai member cùng thêm một người):

| Tín hiệu | Cách tính |
|---|---|
| Tên gần giống | `similarity(name_normalized)` của pg_trgm, có tính cả tên thường gọi và tên khác |
| Năm sinh / năm mất | lệch ≤ 3 năm thì cộng điểm, lệch nhiều thì trừ |
| Cùng cha hoặc mẹ | cộng điểm mạnh (anh chị em ruột trùng tên là rất hiếm) |
| Cùng vợ/chồng | cộng điểm mạnh |
| Cùng đời, cùng chi | cộng điểm |
| Khác giới tính | loại |

Điểm ≥ ngưỡng cao → **cảnh báo đỏ** (gần như chắc chắn trùng). Điểm ở mức trung bình → **cảnh báo vàng**. Ngưỡng sẽ được tinh chỉnh dần khi có dữ liệu thật.

### 7.3 Lỗi chặn (không duyệt được)
- **Vòng lặp tổ tiên**: một người trở thành tổ tiên của chính mình (kiểm tra bằng truy vấn đệ quy).
- Hơn một **cha ruột** hoặc hơn một **mẹ ruột**.
- Kết hôn với tổ tiên hoặc hậu duệ trực hệ; tự nối quan hệ với chính mình.
- Hồ sơ gốc đã bị **xoá hoặc gộp** sau khi đề xuất được gửi.

### 7.4 Cảnh báo logic (admin phải tick "đã kiểm tra")
- **Xung đột nhánh**: đề xuất đặt cha/mẹ khác cho người **đã có cha/mẹ**, tức là chuyển cả nhánh. Hiện số hậu duệ bị ảnh hưởng và cây trước/sau.
- Đời thứ không khớp (con không phải đời cha + 1).
- Con sinh trước cha mẹ; cha mẹ dưới 13 tuổi hoặc quá lớn tuổi khi sinh con.
- Con sinh sau khi mẹ đã mất, hoặc hơn 1 năm sau khi cha mất; ngày mất trước ngày sinh.
- Vợ chồng chênh nhau quá nhiều tuổi; trùng thứ tự con (hai người cùng là "con thứ 2").
- **Xung đột đồng thời**: trường mà đề xuất muốn sửa đã bị người khác sửa sau khi đề xuất được gửi (so sánh `version` với `base_snapshot`). Hiện cả ba giá trị: gốc, hiện tại, đề xuất.
- Người được đề xuất **trùng với một đề xuất khác đang chờ duyệt**.

### 7.5 Công cụ gộp hồ sơ (admin)
Dành cho các trường hợp trùng đã lọt vào cây. Admin chọn hai hồ sơ → so sánh từng trường → chọn giữ giá trị nào → hệ thống chuyển toàn bộ quan hệ, ảnh, tài khoản sang hồ sơ giữ lại. Hồ sơ còn lại được đánh dấu `merged_into_id`, không xoá hẳn. Thao tác gộp được ghi audit đầy đủ và **khôi phục được**.

## 8. Khả năng mở rộng (vài chục đời, ≥100.000 người)

- **Không bao giờ tải cả cây** về trình duyệt. API `GET /api/tree?root=&direction=down|up&depth=` trả về một "cửa sổ" vài đời; mỗi người kèm **số hậu duệ đang ẩn**. Mở nhánh nào thì tải nhánh đó.
- Truy vấn tổ tiên/hậu duệ bằng `WITH RECURSIVE`, có index ở `parent_child(parent_id)` và `(child_id)`. Ở độ sâu vài chục đời, kiểu truy vấn này vẫn rất nhanh.
- Lưu sẵn cột `generation` và **số hậu duệ** (cập nhật trong cùng transaction khi duyệt).
- Nếu sau này đo thấy chậm thì thêm **bảng closure** `(ancestor_id, descendant_id, depth)`. Chỉ phần truy vấn bên trong phải đổi, API giữ nguyên.
- Tìm kiếm và dò trùng chạy ở server bằng index GIN pg_trgm, có phân trang.
- Frontend: React Flow chỉ vẽ các node đang nằm trong khung nhìn; layout tính trong Web Worker khi số node lớn.
- Ảnh có thumbnail; danh sách luôn phân trang.
- Backend không giữ trạng thái trong bộ nhớ → chạy thêm nhiều instance được khi cần.

## 9. API (phác thảo)

```
POST /api/auth/register | login | logout | verify-email | forgot-password | reset-password
GET  /api/me                     PATCH /api/me/password
GET  /api/tree                   GET  /api/people?q=&generation=&branch=&page=
GET  /api/people/{id}            GET  /api/people/{id}/relatives
POST /api/integrity/check        -- kiểm tra trùng/xung đột trước khi gửi (form gọi trực tiếp)
POST /api/requests               GET  /api/requests/mine        POST /api/requests/{id}/withdraw
GET  /api/admin/requests         GET  /api/admin/requests/{id}
POST /api/admin/requests/{id}/approve | reject
GET  /api/admin/users            POST /api/admin/users/{id}/approve | reject | role | link-person
POST /api/admin/merge            GET  /api/admin/activity
POST /api/media/upload-url       GET  /api/media?person=
```
Ngoài nhóm `/api/auth/*`, **mọi endpoint đều yêu cầu member đã được duyệt**. Quy tắc này được áp ở tầng router (mặc định từ chối), không phụ thuộc vào việc từng endpoint có nhớ kiểm tra hay không.

## 10. Bảo mật

Mục tiêu: không bị quét lỗ hổng tự động, không bị dò mật khẩu, không bị can thiệp dữ liệu, và nếu có sự cố thì truy vết và khôi phục được.

### 10.1 Hạ tầng & chống quét
- Đặt toàn bộ sau **Cloudflare**: WAF (bộ luật OWASP), Bot Fight Mode, chống DDoS, rate limit ở biên. **IP máy chủ gốc được giấu.**
- Máy chủ **không mở cổng nào ra Internet**: dùng **Cloudflare Tunnel**, hoặc firewall chỉ cho dải IP của Cloudflare đi vào.
- Postgres và FastAPI chỉ nằm trong **mạng nội bộ**; chỉ Next.js là cửa vào. Ở môi trường dev, mọi cổng chỉ bind `127.0.0.1` (đã làm trong `docker-compose.yml`).
- **Tắt `/docs`, `/redoc`, `/openapi.json` ở production.** Không trả header phiên bản server; trang lỗi chung chung, không lộ stack trace.
- Chặn sẵn các đường dẫn mà công cụ quét hay dò (`/.env`, `/.git`, `/wp-admin`, `/phpmyadmin`…) ở WAF; IP dò liên tục bị chặn tạm thời.
- **Chống cào dữ liệu**: không có chế độ khách, nên bot không đăng nhập thì không thấy gì ngoài trang đăng nhập. Đăng ký được thì vẫn phải qua xác thực email **và** admin duyệt bằng tay, nên tài khoản ảo cũng không vào được.
- Ngay cả với member: API giới hạn tốc độ theo tài khoản, mỗi lần chỉ trả một cửa sổ cây có độ sâu tối đa, danh sách luôn phân trang. Tài khoản nào tải dữ liệu bất thường (ví dụ duyệt hàng nghìn hồ sơ trong vài phút) sẽ bị **tạm khoá tự động và báo admin**.
- `robots.txt` chặn tất cả + header `X-Robots-Tag: noindex`.
- ID dùng **UUID ngẫu nhiên** chứ không phải số tăng dần → không đoán được ID để duyệt lần lượt.

### 10.2 Xác thực
- Mật khẩu băm bằng **Argon2id**. Tối thiểu 10 ký tự; chặn các mật khẩu phổ biến (danh sách offline).
- **Chống dò mật khẩu**: giới hạn theo IP và theo tài khoản. Sai 5 lần → khoá tạm, thời gian khoá tăng dần, gửi email cảnh báo cho chủ tài khoản. Có Turnstile trên các form đăng nhập, đăng ký, quên mật khẩu.
- **Không để lộ email nào đã đăng ký**: đăng ký và quên mật khẩu luôn trả cùng một thông báo, thời gian phản hồi như nhau.
- Token xác thực email và đặt lại mật khẩu: 32 byte ngẫu nhiên, **chỉ lưu bản hash**, dùng một lần, hết hạn nhanh.
- Phiên đăng nhập: cookie `HttpOnly; Secure; SameSite=Lax`, prefix `__Host-`. Token chỉ lưu hash trong DB. Hết hạn sau một thời gian không hoạt động và có hạn tối đa tuyệt đối. Cấp token mới mỗi lần đăng nhập. Đổi hoặc đặt lại mật khẩu thì **thu hồi mọi phiên**.
- **Admin bắt buộc bật 2FA (TOTP)** bằng app Google Authenticator… (đã chốt).
- **Chế độ xác nhận lại**: các thao tác nhạy cảm (cấp quyền admin, xoá người, gộp hồ sơ, đổi email) yêu cầu nhập lại mật khẩu hoặc mã 2FA.
- Gửi email thông báo khi: đổi mật khẩu, đổi email, đăng nhập từ thiết bị mới, được cấp quyền admin.

### 10.3 Phân quyền
- **Mặc định từ chối**: router gốc của API bắt buộc member đã được duyệt; chỉ nhóm `/api/auth/*` được mở. Nhóm `/api/admin/*` yêu cầu thêm quyền admin. Có test CI quét toàn bộ route để chắc không endpoint nào lọt.
- Kiểm tra quyền trên **từng bản ghi** (chống IDOR): member chỉ sửa hoặc rút được đề xuất của chính mình.
- Tài khoản `pending`, `suspended` hoặc chưa xác thực email chỉ gọi được các API xác thực.
- Frontend: `proxy.ts` chuyển người chưa đăng nhập về `/login` và tài khoản chưa duyệt về `/pending`. Đây chỉ là tiện lợi giao diện; **backend mới là nơi chặn thật**.
- Admin không thể tự gỡ quyền admin cuối cùng. Mọi thay đổi quyền đều được báo tới **tất cả admin**.

### 10.4 Chống can thiệp qua web
- **CSRF**: cookie `SameSite=Lax`, kiểm tra header `Origin`/`Sec-Fetch-Site` trên mọi request thay đổi dữ liệu, và bắt buộc header tuỳ chỉnh.
- **XSS**: React tự escape; markdown render **không cho phép HTML** và có sanitize. **CSP chặt có nonce** (không `unsafe-inline` cho script).
- Header bảo mật: HSTS (preload), `X-Content-Type-Options: nosniff`, `frame-ancestors 'none'`, `Referrer-Policy: strict-origin-when-cross-origin`, `Permissions-Policy`.
- **SQL injection**: chỉ dùng truy vấn tham số hoá của SQLAlchemy; cấm nối chuỗi SQL (ruff rule `S608` bật trong CI).
- Giới hạn kích thước request body; Pydantic validate chặt (độ dài tối đa, kiểu dữ liệu, không nhận trường lạ).
- **Upload**: presigned PUT (R2 không hỗ trợ presigned POST) có ký kèm `Content-Type` và `Content-Length` nên không đổi được loại/dung lượng file, hết hạn sau 5 phút; worker kiểm tra lại kích thước thật; file nằm ở vùng cách ly, được kiểm tra magic bytes và **encode lại** trước khi ai xem được; tên file ngẫu nhiên; PDF luôn trả về dạng tải xuống.

### 10.5 Dữ liệu & bí mật
- Bí mật chỉ nằm trong biến môi trường hoặc secret manager, **không bao giờ commit** (`.env` đã được gitignore).
- **Quyền tối thiểu**:
  - Token R2 chỉ có quyền trên đúng một bucket.
  - User DB của app không phải superuser và **không có quyền UPDATE/DELETE trên `audit_log`**.
  - Migration chạy bằng một user DB riêng.
- Secret TOTP của admin được **mã hoá** trước khi lưu.
- **Backup**: `pg_dump` hằng đêm, mã hoá, đẩy lên bucket R2 riêng với credential riêng (app chính không xoá được). Giữ 30 ngày, **thử khôi phục định kỳ**.
- Xoá dữ liệu là xoá mềm; audit log lưu trạng thái trước/sau → khôi phục được từng thay đổi.

### 10.6 Giám sát & truy vết
- `audit_log` ghi ai làm gì, lúc nào, từ IP nào, dữ liệu trước và sau. Không ai sửa được, kể cả admin.
- Ghi riêng các **sự kiện bảo mật**: đăng nhập sai, tài khoản bị khoá, đổi quyền, đặt lại mật khẩu. Gửi cảnh báo cho admin khi có bất thường (ví dụ nhiều lần đăng nhập sai từ cùng một IP, hoặc có admin mới).
- Theo dõi lỗi bằng Sentry (hoặc dịch vụ tương đương), có lọc bỏ dữ liệu cá nhân.

### 10.7 Quy trình phát triển
- CI chạy: `ruff` (bao gồm bộ luật bảo mật `S`/bandit), `pytest`, `pip-audit`, `npm audit`, ESLint, và quét secret (gitleaks).
- Có test riêng cho phân quyền: với mỗi endpoint, kiểm tra người chưa đăng nhập / chưa duyệt / member / admin bị chặn hoặc được phép đúng như bảng ở mục 3.
- Dependabot/Renovate tự cập nhật thư viện. Docker image ghim phiên bản và chạy bằng user không phải root.
- Trước khi ra mắt: tự rà soát theo **OWASP ASVS level 2** và quét bằng OWASP ZAP.

## 11. Cấu trúc thư mục

```
family-web/
  docker-compose.yml       Postgres (127.0.0.1:5434) + Mailpit (127.0.0.1:8025)
  .env.example             mẫu biến môi trường (.env thật không commit)
  docs/PLAN.md
  frontend/                Next.js 16
    src/app/
      (auth)/              login/, register/, verify-email/, forgot-password/, reset-password/, pending/
      (member)/            page.tsx, tree/, people/, events/, media/, contribute/, me/
      admin/               requests/, users/, merge/, activity/, settings/
    src/components/tree/   FamilyTree.tsx, CoupleNode.tsx, layout.worker.ts
    src/components/forms/  PersonWizard.tsx, DuplicateCandidates.tsx, IssuePanel.tsx …
    src/lib/api/           client sinh từ OpenAPI
    src/proxy.ts           chặn trang member/admin khi chưa đăng nhập (chỉ để chuyển hướng)
  backend/                 FastAPI (uv)
    alembic/               migrations
    src/app/
      main.py
      core/                config, security (hash, token, session), rate_limit, headers
      db/                  session, base
      models/              user, person, relation, media, request, audit, job
      schemas/             Pydantic request/response
      api/                 auth, people, tree, requests, admin, media
      services/            integrity (trùng + xung đột), apply (áp dụng đề xuất), notify, email, r2, lunar
      worker.py            xử lý jobs (email, ảnh, dọn dẹp)
    tests/
```

## 12. Lộ trình

| Giai đoạn | Nội dung | Kết quả |
|---|---|---|
| **0. Nền tảng & bảo mật cơ bản** | Models + migration đầu tiên; xác thực đầy đủ (đăng ký, xác thực email, đăng nhập, quên mật khẩu, khoá khi sai nhiều, session); phân quyền; header bảo mật, CSRF, rate limit; Next.js gọi API qua rewrite, sinh client OpenAPI; layout và theme; script tạo admin đầu tiên; CI | ✅ Đăng nhập an toàn, có admin. Còn lại: Turnstile chống bot (cần domain Cloudflare thật) |
| **1. Gia phả (xem)** | Admin nhập Thủy tổ và các đời đầu; hồ sơ (kèm học vấn, các dòng mô tả); danh sách, tìm kiếm không dấu; **cây tải dần theo nhánh**; danh sách theo đời | Member xem được cây |
| **2. Đề xuất & duyệt** | Trình hướng dẫn thêm người; form sửa; **module dò trùng và xung đột**; hàng chờ duyệt, so sánh trước/sau, bảng cảnh báo; thông báo cho admin; nhật ký hoạt động | Member đóng góp được, admin kiểm soát được |
| **3. Tài khoản & quản trị** | Duyệt tài khoản và gắn người; mời qua email; phân quyền admin; 2FA cho admin; công cụ gộp hồ sơ | Sẵn sàng mời cả họ vào |
| **4. Ảnh & tư liệu** | Upload R2 có cách ly và encode lại; album; tag người; duyệt ảnh; ảnh đại diện | Có thư viện ảnh |
| **5. Hoàn thiện** | Lịch giỗ âm lịch; quan hệ và xưng hô giữa hai người; xuất PDF cây; backup tự động; rà soát bảo mật ASVS/ZAP; deploy | Ra mắt |

## 13. Quyết định đã chốt thêm

1. **Admin bắt buộc 2FA (TOTP).** Tài khoản được cấp quyền admin phải cài 2FA trước khi dùng được các chức năng admin.
