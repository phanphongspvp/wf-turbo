# Error Response Convention — V1

## 1. Khuôn JSON thống nhất cho mọi lỗi

Mọi response lỗi (`4xx` và `5xx`) đều trả về đúng một cấu trúc duy nhất để Frontend và các client xử lý tập trung:

```json
{
  "error": {
    "code": "VALIDATION_ERROR",
    "message": "Dữ liệu đầu vào không hợp lệ.",
    "details": [
      {
        "field": "steps[0].config.url",
        "reason": "Phải là một URL hợp lệ (http/https)"
      }
    ],
    "requestId": "req_01J9XYZ8K2..."
  }
}
```

- `code`: Mã lỗi ổn định dạng `UPPER_SNAKE_CASE` để client/FE xử lý theo nhánh logic (không parse chuỗi `message`).
- `message`: Mô tả ngắn gọn cho người đọc.
- `details`: *(Tùy chọn)* Danh sách chi tiết từng field sai, chủ yếu dùng cho `VALIDATION_ERROR`.
- `requestId`: ID truy vết duy nhất của request (trùng với log server) để tra cứu nhanh khi gặp lỗi.

---

## 2. Phân loại 3 nhóm lỗi & bảng ánh xạ HTTP Status

### Nhóm 1: Validation Error (`400 Bad Request`)
- **Nguyên nhân:** Dữ liệu từ client sai định dạng, thiếu trường bắt buộc, hoặc không khớp Zod schema của loại Node.
- **Ví dụ `code`:** `VALIDATION_ERROR`, `INVALID_WORKFLOW_GRAPH` (vd: step trỏ tới `nextStepKey` không tồn tại hoặc tạo vòng lặp vô hạn).

### Nhóm 2: Auth & Business Rule Error (`401`, `404`, `409`, `422`, `429`)
- **`401 Unauthorized`** (`UNAUTHORIZED`): Thiếu hoặc hết hạn JWT token.
- **`404 Not Found`** (`RESOURCE_NOT_FOUND`): Không tìm thấy Workflow, Execution, Secret hoặc endpoint (hoặc đã soft-delete). Truy cập tài nguyên của người khác cũng trả `404` để **không lộ sự tồn tại** (không dùng `403`).
- **`409 Conflict`**: Xung đột trạng thái hoặc tài nguyên:
  - `EMAIL_ALREADY_EXISTS`
  - `SECRET_ALREADY_EXISTS` (trùng tên secret của cùng user)
  - `EXECUTION_NOT_RETRYABLE` (cố retry Execution không ở trạng thái `FAILED`, kể cả `SKIPPED`)
  - `EXECUTION_NOT_CANCELLABLE` (cố hủy Execution đã kết thúc: `SUCCEEDED` / `FAILED` / `SKIPPED` / `CANCELLED`)
  - `WORKFLOW_VERSION_CONFLICT` (dữ liệu workflow vừa bị request khác cập nhật — optimistic lock theo `version`)
  - `CONCURRENT_LIMIT_EXCEEDED` (vượt quá số Execution chạy song song cho phép — workflow `FORBID` đang có Execution hoạt động; `details[0]` = `{ field: "activeExecutionId", reason: "<uuid>" }`, xem ADR-003)
- **`422 Unprocessable Entity`**:
  - `WORKFLOW_INACTIVE`: dữ liệu đúng cú pháp nhưng không thể xử lý theo luật nghiệp vụ (vd: chạy một Workflow đang tắt).
  - `SCHEDULE_LIMIT_EXCEEDED`: tạo lịch thứ 11 chưa xoá cho cùng một workflow (tối đa 10).
- **`429 Too Many Requests`** (`RATE_LIMITED`): vượt rate limit (hiện áp cho `/auth/register` và `/auth/login`), message kèm thời gian chờ.

**Lưu ý lỗi validation mới:** `PATCH /me` với timezone không phải IANA name, `POST /workflows/:id/schedules` / `PATCH /schedules/:id` với cron sai cú pháp, 6 trường hoặc cron không bao giờ chạy (vd `0 0 31 2 *`) đều trả `400 VALIDATION_ERROR`.

### Nhóm 3: Infrastructure & Unexpected Error (`500`, `503`)
- **`500 Internal Server Error`** (`INTERNAL_SERVER_ERROR`): Lỗi không lường trước trong code (bao gồm lỗi DB không ánh xạ được).
- **`503 Service Unavailable`** (`SERVICE_UNAVAILABLE`): *Dành cho readiness/maintenance (chưa dùng trong V1).*
- **Quy tắc bảo mật bắt buộc:** Tuyệt đối **không trả stack trace, câu SQL hay thông báo lỗi thô từ Prisma/PostgreSQL** về client. Log đầy đủ ở server gắn với `requestId`, chỉ trả message an toàn về client.
