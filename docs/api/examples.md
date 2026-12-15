# API Request / Response Examples — V1

Các ví dụ minh họa cho luồng cốt lõi: **Tạo Workflow → Kích hoạt chạy → Xem trạng thái & Lịch sử → Retry**.

---

## 1. Tạo Workflow kiểm tra website

**Request:** `POST /api/v1/workflows`
```json
{
  "name": "Check Website Health",
  "description": "Gọi thử trang chủ và kiểm tra HTTP 200",
  "steps": [
    {
      "stepKey": "check_http",
      "type": "http",
      "config": {
        "method": "GET",
        "url": "https://example.com",
        "timeoutMs": 5000
      },
      "nextStepKey": "check_status"
    },
    {
      "stepKey": "check_status",
      "type": "condition",
      "config": {
        "field": "steps.check_http.status",
        "operator": "eq",
        "value": 200
      },
      "onTrueStepKey": null,
      "onFalseStepKey": "wait_before_recheck"
    },
    {
      "stepKey": "wait_before_recheck",
      "type": "delay",
      "config": {
        "durationMs": 3000
      },
      "nextStepKey": null
    }
  ]
}
```

**Response:** `201 Created`
```json
{
  "id": "b7a1f3e0-1c2d-4e5f-8a9b-0c1d2e3f4a5b",
  "name": "Check Website Health",
  "description": "Gọi thử trang chủ và kiểm tra HTTP 200",
  "version": 1,
  "isActive": true,
  "concurrencyPolicy": "FORBID",
  "steps": [
    {
      "stepKey": "check_http",
      "type": "http",
      "config": { "method": "GET", "url": "https://example.com", "timeoutMs": 5000 },
      "nextStepKey": "check_status"
    }
  ],
  "createdAt": "2026-12-05T14:00:00.000Z",
  "updatedAt": "2026-12-05T14:00:00.000Z"
}
```

---

## 2. Kích hoạt chạy Workflow thủ công (Async + Idempotency)

**Request:** `POST /api/v1/workflows/b7a1f3e0-1c2d-4e5f-8a9b-0c1d2e3f4a5b/executions`
```http
Authorization: Bearer <jwt_token>
Idempotency-Key: 9f1c2e3d-4a5b-6c7d-8e9f-0a1b2c3d4e5f
```

**Response:** `202 Accepted`
```json
{
  "executionId": "550e8400-e29b-41d4-a716-446655440000",
  "status": "PENDING",
  "statusUrl": "/api/v1/executions/550e8400-e29b-41d4-a716-446655440000"
}
```
> Nếu mạng lag và client gửi lại đúng header `Idempotency-Key` trên, server trả lại chính xác `executionId` này mà không tạo bản ghi mới.

---

## 3. Xem lịch sử Execution (Cursor Pagination)

**Request:** `GET /api/v1/workflows/b7a1f3e0-1c2d-4e5f-8a9b-0c1d2e3f4a5b/executions?limit=2`

**Response:** `200 OK`
```json
{
  "data": [
    {
      "id": "550e8400-e29b-41d4-a716-446655440000",
      "status": "SUCCEEDED",
      "triggerType": "manual",
      "workflowVersion": 1,
      "concurrencyPolicy": "FORBID",
      "attempts": 1,
      "failureCount": 0,
      "nextRetryAt": null,
      "startedAt": "2026-12-05T14:01:01.120Z",
      "finishedAt": "2026-12-05T14:01:01.480Z"
    },
    {
      "id": "440e8400-e29b-41d4-a716-446655440001",
      "status": "FAILED",
      "triggerType": "schedule",
      "workflowVersion": 1,
      "concurrencyPolicy": "FORBID",
      "attempts": 2,
      "failureCount": 2,
      "nextRetryAt": null,
      "startedAt": "2026-12-05T08:00:00.510Z",
      "finishedAt": "2026-12-05T08:00:05.520Z"
    }
  ],
  "pagination": {
    "nextCursor": "MjAyNi0xMi0wNVQwODowMDowMC41MTBaXzQ0MGU4NDAw...",
    "hasMore": true
  }
}
```

---

## 4. Retry Execution thất bại

**Request:** `POST /api/v1/executions/440e8400-e29b-41d4-a716-446655440001/retry`

**Response (hợp lệ):** `202 Accepted`
```json
{
  "executionId": "660e8400-e29b-41d4-a716-446655440002",
  "status": "PENDING",
  "statusUrl": "/api/v1/executions/660e8400-e29b-41d4-a716-446655440002"
}
```

**Response (nếu Execution đã `SUCCEEDED`):** `409 Conflict`
```json
{
  "error": {
    "code": "EXECUTION_NOT_RETRYABLE",
    "message": "Chỉ có thể retry Execution ở trạng thái FAILED.",
    "requestId": "req_01J9XYZ..."
  }
}
```

---

## 5. Secret cho header HTTP (ADR-006)

**Bước 1 — Lưu secret (mã hóa trước khi ghi DB):**

**Request:** `POST /api/v1/secrets`
```json
{ "name": "github_token", "value": "ghp_xxx..." }
```

**Response:** `201 Created` (không bao giờ trả `value`)
```json
{
  "id": "7f3c...-...",
  "name": "github_token",
  "createdAt": "2026-12-05T14:05:00.000Z"
}
```

**Bước 2 — Tham chiếu trong workflow, không dán token thật:**
```json
{
  "stepKey": "call_github",
  "type": "http",
  "config": {
    "method": "GET",
    "url": "https://api.github.com/user",
    "headers": { "Authorization": "Bearer ${secret:github_token}" }
  },
  "nextStepKey": null
}
```

> Khi xem lại execution, `input.headers` được trả về dưới dạng `{ "Authorization": "[REDACTED]" }` để không lộ secret.

---

## 6. Lịch cron & timezone tài khoản (ADR-009)

**Request:** `PATCH /api/v1/me`
```json
{ "timezone": "Asia/Ho_Chi_Minh" }
```

**Request:** `POST /api/v1/workflows/b7a1f3e0-1c2d-4e5f-8a9b-0c1d2e3f4a5b/schedules`
```json
{ "cronExpr": "0 8 * * *", "misfirePolicy": "SKIP" }
```

**Response:** `201 Created`
```json
{
  "id": "9a8b7c6d-5e4f-4a3b-8c2d-1e0f9a8b7c6d",
  "workflowId": "b7a1f3e0-1c2d-4e5f-8a9b-0c1d2e3f4a5b",
  "cronExpr": "0 8 * * *",
  "timezone": "Asia/Ho_Chi_Minh",
  "misfirePolicy": "SKIP",
  "isActive": true,
  "nextRunAt": "2026-12-16T01:00:00.000Z",
  "lastRunAt": null,
  "createdAt": "2026-12-05T14:10:00.000Z",
  "updatedAt": "2026-12-05T14:10:00.000Z"
}
```

> Scheduler tạo execution `PENDING` với `triggerType: "schedule"`, `scheduleId`, `scheduledAt` = slot gốc.
> Khi lần hẹn bị lỡ hoặc bị `FORBID` chặn, lịch sử có dòng `status: "SKIPPED"` và lý do ở `errorMessage`.
