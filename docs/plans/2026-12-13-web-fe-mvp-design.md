# Web FE vận hành (MVP) — Design

**Ngày:** 2026-12-13
**Trạng thái:** Đã duyệt (phương án A)
**Liên quan:** `docs/api/features.md`, `docs/api/openapi.yaml`, `docs/api/error-convention.md`, ADR-001/002/003/005/006

## 1. Mục đích & lý do

Backend hiện đã đủ API cho workflow/execution/secret nhưng chỉ dùng được qua curl/Swagger. Cần một web app nội bộ để:
- thao tác workflow (tạo/sửa/xóa/chạy) nhanh, không viết JSON bằng tay;
- xem execution, log, retry/cancel ngay trên UI;
- quản lý secret;
- theo dõi nhanh trạng thái hệ thống.

## 2. Goals

1. Đăng nhập/đăng ký bằng tài khoản hiện có, JWT lưu client.
2. Danh sách workflow + chạy + xóa mềm.
3. Editor workflow dạng form: 3 loại bước HTTP/Condition/Delay, nối bước bằng dropdown, xem JSON payload.
4. Lịch sử execution theo workflow (lọc status, cursor load-more), chi tiết execution + log, retry/cancel đúng luật backend.
5. Quản lý secret (tạo/liệt kê/xóa; không hiển thị value).
6. Dashboard: execution đang chạy, gần đây, tỉ lệ lỗi gần đây.
7. Build + test FE chạy trong CI, tài liệu cách chạy.

## 3. Non-goals

- Scheduler/cron (backend chưa có API/process) — để Phase B.
- Canvas DAG bằng React Flow, drag-drop node.
- Realtime SSE/WebSocket (dùng polling có kiểm soát).
- RBAC/multi-tenant, i18n đa ngôn ngữ, dark mode, mobile-first.
- Deploy production (reverse proxy/TLS) — Phase 6.

## 4. Ràng buộc

- Không đổi schema DB, không đụng ADR đã chốt.
- Mọi quyết định nghiệp vụ vẫn ở backend; FE chỉ hỗ trợ UX, backend là source of truth.
- Lỗi hiển thị theo `{ error: { code, message, details?, requestId } }`; 401 → về login.
- Không lưu secret đã resolve; không hiển thị value secret.
- Bước đầu tiên trong mảng `steps` là điểm bắt đầu (backend `steps[0]`), không phải `position`.

## 5. Quyết định

| Chủ đề | Quyết định | Lý do |
|---|---|---|
| Vị trí | App riêng `web/` (package.json, tsconfig, vite config riêng) | Không trộn dependency FE vào backend, không đổi build backend |
| Stack | React 19 + Vite + TS strict + Ant Design 5 + React Router 7 + TanStack Query 5 | AntD có sẵn table/form/modal; Query xử lý cache/invalidate |
| Auth | `accessToken` + user trong `localStorage`; decode `exp` khi load; 401 xóa token | Backend chưa có refresh token/revocation |
| API base | Dev: Vite proxy `/api` → `http://localhost:3000`; prod: `VITE_API_BASE_URL` | Tránh CORS ở dev, linh hoạt khi deploy |
| Editor | Form theo bước (không canvas); dropdown cho đích nhánh; tab JSON read-only | Phản ánh đúng mô hình "danh sách có con trỏ" của backend |
| Validate FE | Mirror luật graph cơ bản (trùng key, đích không tồn tại, self-loop, chu trình, unreachable) | Báo lỗi sớm; backend vẫn validate lại |
| Dashboard | Thêm `GET /api/v1/executions` xuyên workflow | Tránh N+1; số liệu nhất quán, dùng được cho lọc/tìm kiếm sau này |

## 6. Thay đổi backend

### `GET /api/v1/executions`

- Query: `status?` (`PENDING|RUNNING|SUCCEEDED|FAILED|CANCELLED`), `cursor?`, `limit` (1–100, mặc định 20).
- Chỉ trả execution thuộc workflow **chưa xóa mềm** của user hiện tại.
- Sắp xếp `createdAt DESC, id DESC`; cursor giống endpoint theo workflow.
- Response: `{ data: ExecutionSummary[], pagination: { nextCursor, hasMore } }`.
- Không có tham số `workflowId`; endpoint theo workflow vẫn giữ nguyên.
- Test: ownership chéo user, lọc status, cursor, 401.

## 7. Cấu trúc FE

```text
web/
├── package.json / tsconfig.json / vite.config.ts / vitest.config.ts / index.html
└── src/
    ├── main.tsx, App.tsx, styles.css
    ├── api/        # client, types, hooks theo tài nguyên
    ├── auth/       # token storage, RequireAuth
    ├── components/ # AppLayout, PageHeader, JsonView, StatusTag...
    ├── lib/        # graph validation, workflow form mapping, format
    └── pages/      # Login, Dashboard, Workflows, WorkflowEditor, WorkflowDetail, ExecutionDetail, Secrets
```

## 8. Trải nghiệm chính

- **Login**: form email/password; lỗi 401/409/429 hiển thị message từ backend.
- **Danh sách workflow**: bảng có tên, số bước, policy, active, cập nhật; nút Chạy (thông báo 202 + link execution), Sửa, Xóa (confirm), Xem lịch sử.
- **Editor**: thông tin chung; danh sách bước dạng Card, badge "Bắt đầu" cho bước đầu; thêm bước mới tự nối `nextStepKey` từ bước cuối nếu bước đó chỉ có một nhánh; đích nhánh là dropdown (trừ chính nó); HTTP có headers dạng key/value, body JSON có kiểm tra parse; Condition có kiểu value string/number/boolean; Delay duration ms; tab JSON; lỗi graph hiển thị theo bước.
- **Chi tiết workflow**: thông tin + nút chạy + bảng execution lọc status, tải thêm bằng cursor.
- **Chi tiết execution**: trạng thái, các bước (attempt, thời lượng, output JSON), log; retry khi `FAILED`, cancel khi `PENDING/RUNNING`; tự refresh 2s khi đang chạy.
- **Secret**: bảng tên/ngày tạo; modal thêm; xóa confirm; ghi chú value không hiển thị lại.
- **Dashboard**: 4 thẻ (đang hoạt động, 24h gần đây, thất bại, workflow) + bảng 20 execution gần nhất; refresh 10s.

## 9. Xử lý lỗi & trạng thái

- Loading: Skeleton/Spin; rỗng: Empty có hướng dẫn; lỗi: Alert + nút thử lại.
- 401: xóa token, điều hướng `/login`, giữ `returnTo`.
- 409 `WORKFLOW_VERSION_CONFLICT`: thông báo dữ liệu đã đổi, tải lại bản mới.
- 429: hiển thị thời gian chờ từ message.
- Validation 400: map `details.field` về form khi có thể, còn lại hiển thị danh sách lỗi.

## 10. Acceptance criteria

1. `npm --prefix web run build` và `npm --prefix web test` pass; CI có job web.
2. Đăng nhập → tạo workflow 2 bước HTTP → Condition → chạy → xem execution/log/retry hoạt động end-to-end với backend local.
3. Editor chặn được graph lỗi cơ bản trước khi gửi; backend vẫn là lớp chặn cuối.
4. Dashboard hiển thị đúng execution của riêng user, có lọc/tải thêm ở trang workflow.
5. Secret tạo/xóa được; không có chỗ nào hiển thị value/ciphertext.
6. Tài liệu README có cách chạy FE; OpenAPI/features có endpoint `GET /executions`.

## 11. Rủi ro & đánh đổi

- JWT trong `localStorage` chịu rủi ro XSS; chấp nhận cho công cụ cá nhân, ghi chú rõ.
- Endpoint `GET /executions` lọc theo join `workflows.user_id`; ở quy mô lớn cần index/bảng denormalize — chưa cần V1.
- FE mirror validation graph có thể lệch backend khi luật đổi; giữ hàm nhỏ, test, và luôn hiển thị lỗi server.
- Polling 2s/10s tạo tải nhẹ; chỉ bật khi tab đang mở, dừng khi trạng thái kết thúc.

## 12. Phase B (sau)

- ADR + API CRUD schedule + scheduler process (cron timezone/DST/lock).
- Tab lịch trên FE, realtime SSE, canvas DAG, metrics dashboard.
