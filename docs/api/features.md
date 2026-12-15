# Danh sách API & tính năng — V1

Base URL: `/api/v1`. Mọi endpoint đều yêu cầu `Authorization: Bearer <token>`, trừ Auth và Health. Chi tiết request/response sẽ được bổ sung bằng Swagger sau.

## Auth

| API | Tính năng |
|---|---|
| `POST /auth/register` | Đăng ký tài khoản, trả về JWT |
| `POST /auth/login` | Đăng nhập, trả về JWT |
| `GET /me` | Xem `id`, `email`, `timezone` (IANA name) của tài khoản |
| `PATCH /me` | Đổi `timezone`; sau đó lịch tạo mới sẽ chép timezone mới |

## Workflow

| API | Tính năng |
|---|---|
| `POST /workflows` | Tạo workflow gồm các bước `http` / `condition` / `delay`, chọn concurrency policy (`FORBID` mặc định / `ALLOW` / `REPLACE`) |
| `GET /workflows` | Liệt kê workflow của mình |
| `GET /workflows/:id` | Xem chi tiết workflow và các bước |
| `PUT /workflows/:id` | Sửa workflow (thay toàn bộ các bước, tăng `version`); bật/tắt workflow |
| `DELETE /workflows/:id` | Xóa mềm workflow: tắt schedule liên quan, hủy các execution đang chạy |

## Execution

| API | Tính năng |
|---|---|
| `POST /workflows/:id/executions` | Chạy workflow (bất đồng bộ, trả `202`); chống tạo trùng bằng `Idempotency-Key`; áp dụng concurrency policy |
| `GET /executions` | Lịch sử execution xuyên workflow của user; lọc `status`, phân trang cursor |
| `GET /workflows/:id/executions` | Lịch sử chạy của workflow: lọc theo trạng thái, phân trang bằng cursor |
| `GET /executions/:id` | Xem trạng thái execution và kết quả từng bước |
| `GET /executions/:id/logs` | Xem log thực thi (mới nhất theo `limit`, tối đa 200) |
| `POST /executions/:id/cancel` | Hủy execution đang `PENDING`/`RUNNING` |
| `POST /executions/:id/retry` | Chạy lại execution `FAILED` từ bước đầu, dùng snapshot gốc và `concurrencyPolicy` của execution gốc (không retry được `SKIPPED`) |

Trạng thái execution: `PENDING`, `RUNNING`, `SUCCEEDED`, `FAILED`, `SKIPPED` (bỏ lần hẹn do misfire hoặc `FORBID`, lý do nằm ở `errorMessage`), `CANCELLED`.

## Schedule

| API | Tính năng |
|---|---|
| `POST /workflows/:id/schedules` | Tạo lịch cron 5 trường; `misfirePolicy` mặc định `RUN_ONCE`; chép timezone tài khoản lúc tạo; tối đa 10 lịch chưa xoá/workflow (vượt → `422 SCHEDULE_LIMIT_EXCEEDED`) |
| `GET /workflows/:id/schedules` | Liệt kê lịch chưa xoá của workflow |
| `PATCH /schedules/:id` | Sửa `cronExpr` / `misfirePolicy` / `isActive`; đổi cron hoặc bật lại → tính lại `nextRunAt` từ hiện tại |
| `DELETE /schedules/:id` | Xoá mềm (`deleted_at` + `isActive=false`) |

Scheduler process quét lịch đến hạn mỗi 5 giây, dùng `pg_try_advisory_xact_lock` chống hai bản chạy chồng và unique index `(schedule_id, scheduled_at)` chống tạo trùng; mỗi lần hẹn có đúng một dòng execution (`PENDING` hoặc `SKIPPED`).

## Secret

Dùng cho header của bước `http`: khai báo `${secret:<name>}` thay vì dán token vào workflow.

| API | Tính năng |
|---|---|
| `POST /secrets` | Lưu secret mới (mã hóa AES-256-GCM trước khi ghi DB), trả `201` kèm `{ id, name, createdAt }` |
| `GET /secrets` | Liệt kê tên secret của mình (không bao giờ trả giá trị) |
| `DELETE /secrets/:name` | Xóa secret theo tên |

## Hệ thống

| API | Tính năng |
|---|---|
| `GET /health` | Kiểm tra API còn sống (nằm ngoài prefix `/api/v1`) |

## Tính năng xuyên suốt

- **Chỉ thấy dữ liệu của mình:** truy cập tài nguyên của người khác nhận `404`.
- **Snapshot:** mỗi lần chạy dùng bản chụp workflow tại thời điểm trigger, nên sửa workflow không ảnh hưởng execution đang chạy.
- **Tự phục hồi khi worker chết:** execution bị kẹt được đánh `FAILED` sau khoảng 30 giây (ADR-003).
- **Lịch cron bền trong DB:** restart không mất lịch; lần hẹn lỡ xử lý theo `SKIP`/`RUN_ONCE`, có dấu vết `SKIPPED` (ADR-009).
- **Dừng worker an toàn:** khi deploy/stop, job chưa xong trong 3 giây được trả về hàng đợi và chạy lại ở lượt sau (ADR-004).
- **Retry tự động:** lỗi tạm thời được retry có backoff (`failure_count`, `next_retry_at`, ADR-007); lỗi không retryable thì `FAILED` ngay.
- **An toàn HTTP ra ngoài:** chặn SSRF (localhost, private IP, cloud metadata), giới hạn redirect/thời gian/kích thước response (ADR-005).
- **Secret không rò rỉ:** giá trị secret chỉ giải mã lúc chạy, không lưu vào snapshot; header trong response API bị che `[REDACTED]`.
- **Lỗi thống nhất:** mọi lỗi theo khuôn trong `error-convention.md` (5xx không lộ stack/SQL).
