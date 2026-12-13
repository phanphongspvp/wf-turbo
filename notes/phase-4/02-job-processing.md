# Phase 4 — Bài 2: Job Processing (PostgreSQL làm Queue)

## 1. Producer / Consumer

- **Producer = API.** `POST /workflows/:id/executions` chỉ `INSERT` dòng `executions` với `status='PENDING'` rồi trả `202`; API không chạy workflow.
- **Consumer = Worker** (`src/entrypoints/worker.ts`): poll mỗi 1 giây, claim → chạy → ghi kết quả.
- Job và dữ liệu nghiệp vụ cùng một PostgreSQL (ADR-002) nên **không có dual-write**; thêm Redis sẽ tạo ra hai nguồn sự thật.

## 2. Claim job: `FOR UPDATE SKIP LOCKED`

- Query nằm ở `src/modules/execution/infrastructure/postgres-job-queue.ts`: CTE chọn 1 dòng `PENDING` đến hạn, `FOR UPDATE SKIP LOCKED`, rồi `UPDATE ... RETURNING` sang `RUNNING`.
- **`SKIP LOCKED`**: nhiều Worker cùng poll sẽ bỏ qua dòng đang bị khóa, nên không hai worker nhận cùng job. Đây là pessimistic lock đúng chỗ vì tranh chấp cao.
- `next_retry_at IS NULL OR next_retry_at <= NOW()` biến backoff thành "chưa đến hạn thì chưa ai được lấy".
- Index `idx_executions_pending_queue (next_retry_at, created_at) WHERE status='PENDING'` khớp đúng query.

## 3. Lease, heartbeat, reaper (ADR-003)

| Khái niệm | Giá trị | Ý nghĩa |
|---|---|---|
| Lease | 30 giây | Job `RUNNING` có `locked_at` cũ hơn 30s coi như mất chủ |
| Heartbeat | mỗi 10s (`leaseMs / 3`) | `locked_at = NOW()` nếu vẫn `RUNNING` và `lock_version` khớp |
| Reaper | mỗi `leaseMs / 2` | Quét job hết lease → `FAILED`, đóng step dở, ghi event |

- Heartbeat chạy song song với runner, **không** gửi giữa các bước, nên bước delay 60s vẫn được gia hạn đều.
- Heartbeat trả `false` (0 dòng) = job đã bị hủy/REPLACE/reaper thu hồi → abort runner.
- Reaper chạy trong từng Worker trước khi claim, không cần tiến trình riêng; `SKIP LOCKED` tránh thu hồi trùng.
- Heartbeat và reaper dùng `NOW()` của PostgreSQL để tránh lệch đồng hồ giữa các máy.

## 4. Worker pool và concurrency policy

- Một Worker process chạy **một job tại một thời điểm**; tăng concurrency bằng nhiều process/container, không phải thread pool.
- Phân biệt: **worker concurrency** (số job chạy cùng lúc toàn hệ thống, do số Worker quyết định) và **workflow concurrency policy** (một workflow có được nhiều execution hoạt động không).
- Policy `ALLOW` / `FORBID` / `REPLACE` (mặc định `FORBID`) được chụp vào execution lúc trigger; DB cưỡng chế bằng partial unique index:

```sql
CREATE UNIQUE INDEX uq_executions_active_per_workflow ON executions (workflow_id)
WHERE status IN ('PENDING','RUNNING') AND concurrency_policy IN ('FORBID','REPLACE');
```

- `FORBID`: vi phạm index → `409 CONCURRENT_LIMIT_EXCEEDED` kèm `activeExecutionId`.
- `REPLACE`: một transaction hủy execution đang hoạt động + đóng step dở + tạo mới.
- `ALLOW`: không vào index, nhiều execution song song.

## 5. Graceful shutdown (ADR-004)

- `SIGTERM/SIGINT` → ngừng claim, đánh thức vòng poll đang ngủ → chờ tối đa **3 giây** → abort job → runner đóng bước dở → release job.
- Release chỉ thành công khi worker **còn sở hữu**: `WHERE status='RUNNING' AND lock_version=$2`; job vừa bị hủy/REPLACE/reaper thu hồi thì giữ nguyên.
- 3 giây nhỏ hơn grace period 10 giây của `docker stop`, đủ thời gian release + đóng DB.
- Job ngắn kịp xong nên không chạy lặp; job dài bị release và chạy lại từ đầu (at-least-once), `execution_steps.attempt` phân biệt các lượt.

## 6. Retry policy (ADR-007)

- Hai bộ đếm: `attempts` = số lượt chạy (tăng mỗi lần claim, kể cả release), `failure_count` = số lần lỗi thật.
- Domain phân loại: mạng/timeout/HTTP 5xx = retryable; HTTP 3xx/4xx, lỗi cấu hình, secret thiếu = non-retryable.
- `finishExecution`: `FAILED` + retryable + `failure_count + 1 < max_attempts` (mặc định 3) → `PENDING`, `next_retry_at = now + backoff`.
- Backoff hiện tại `min(60s, 1s × 2^failure_count)` → 1s, 2s, 4s… trần 60s; **chưa có jitter** dù ADR có nhắc.
- Reaper tăng `failure_count` nhưng vẫn đánh `FAILED`; chưa tự retry job bị thu hồi.

## 7. Vì sao V1 chưa dùng Redis/BullMQ

- Quy mô cá nhân, một PostgreSQL đủ vài job/giây; tránh dual-write; không thêm dịch vụ phải backup/monitor; `SKIP LOCKED` + lease/reaper đã đủ phân phối và phục hồi.
- **Xem lại khi** throughput vượt khả năng DB, cần priority/delay chính xác, cần nhiều consumer độc lập/routing, hoặc tải poll/UPDATE ảnh hưởng API. Khi đó chuyển queue sang Redis/BullMQ nhưng vẫn giữ policy/ownership ở PostgreSQL.

## 8. Chưa làm

- ❌ Timeout toàn execution (chỉ có timeout từng bước HTTP + lease).
- ❌ DLQ cho job lỗi mãi (dừng ở `FAILED`, retry thủ công).
- ❌ Priority queue (FIFO theo `created_at`/`next_retry_at`); metrics queue depth (Phase 6).

## Ghi nhớ nhanh

- [ ] Producer = INSERT `PENDING`; Consumer = claim bằng `FOR UPDATE SKIP LOCKED`.
- [ ] Lease 30s + heartbeat 10s + reaper ~15s: job kẹt tự được gỡ, không cần tiến trình riêng.
- [ ] `FORBID/REPLACE` do partial unique index cưỡng chế, không do code kiểm tra.
- [ ] Shutdown: drain 3s rồi release, chỉ khi còn sở hữu job.
- [ ] `attempts` ≠ `failure_count`; backoff 1/2/4… trần 60s, tối đa 3 lần lỗi.

## Thuật ngữ

`Job Queue` · `Producer / Consumer` · `Worker Pool` · `FOR UPDATE SKIP LOCKED` · `Lease` · `Heartbeat` · `Reaper` · `Concurrency Policy` · `Graceful Shutdown` · `Exponential Backoff`
