# Indexing Strategy — V1 (PostgreSQL)

**Nguyên tắc:** Chỉ tạo index cho các truy vấn cốt lõi đã xác định (access patterns), tuân thủ **Leftmost Prefix Rule** (cột `=` trước, cột range / `ORDER BY` sau) và dùng **Partial Index** để giảm kích thước index cũng như chi phí ghi.

---

## 1. Danh sách Index & Lý do

### Bảng `workflows`
```sql
-- Danh sách workflow đang hoạt động của một user, mới nhất trước
CREATE INDEX idx_workflows_user_active
    ON workflows (user_id, created_at DESC)
    WHERE deleted_at IS NULL;
```
- **Phục vụ:** `GET /workflows` của người dùng hiện tại.
- **Lý do partial:** Loại bỏ các workflow đã soft-delete khỏi index.

### Bảng `workflow_steps`
- Đã có sẵn unique index từ `CONSTRAINT uq_workflow_steps_key UNIQUE (workflow_id, step_key)`.
```sql
-- Lấy toàn bộ bước theo thứ tự khi mở editor hoặc chụp snapshot
CREATE INDEX idx_workflow_steps_workflow_pos
    ON workflow_steps (workflow_id, position ASC);
```

### Bảng `schedules`
```sql
-- Scheduler quét lịch đến hạn: WHERE is_active = true AND next_run_at <= NOW()
CREATE INDEX idx_schedules_due
    ON schedules (next_run_at ASC)
    WHERE is_active = TRUE;

-- Xem danh sách lịch của một workflow
CREATE INDEX idx_schedules_workflow
    ON schedules (workflow_id);
```
- **Lý do partial:** Bỏ qua các lịch đã tắt, giúp vòng quét Scheduler cực nhanh và gọn.

### Bảng `executions`
```sql
-- 1. Chống Duplicate Execution từ Scheduler (unique partial index)
CREATE UNIQUE INDEX uq_executions_schedule_slot
    ON executions (schedule_id, scheduled_at)
    WHERE schedule_id IS NOT NULL;

-- 2. Chống chạy chồng theo concurrency policy (ADR-003)
CREATE UNIQUE INDEX uq_executions_active_per_workflow
    ON executions (workflow_id)
    WHERE status IN ('PENDING', 'RUNNING')
      AND concurrency_policy IN ('FORBID', 'REPLACE');

-- 3. Chống tạo trùng khi client retry (Idempotency-Key)
CREATE UNIQUE INDEX uq_executions_idempotency
    ON executions (workflow_id, idempotency_key);

-- 4. Màn hình lịch sử chạy của một Workflow (phân trang theo thời gian)
CREATE INDEX idx_executions_workflow_created
    ON executions (workflow_id, created_at DESC, id DESC);

-- 5. V1 Worker Queue: poll job PENDING đến hạn chạy/retry
CREATE INDEX idx_executions_pending_queue
    ON executions (next_retry_at ASC NULLS FIRST, created_at ASC)
    WHERE status = 'PENDING';

-- 6. Reaper: phát hiện job bị kẹt ở trạng thái RUNNING quá lâu (Worker crash)
CREATE INDEX idx_executions_stuck_running
    ON executions (locked_at ASC)
    WHERE status = 'RUNNING';
```
- **Điểm nhấn:**
  - Index #4 thêm `id DESC` ở cuối để hỗ trợ **Cursor Pagination** ổn định khi có 2 execution cùng timestamp.
  - Index #5 và #6 là **Partial Index** — khi execution xong (`SUCCEEDED` / `FAILED` / `CANCELLED`), nó tự động biến mất khỏi index nên kích thước index queue luôn cực nhỏ bất chấp lịch sử có hàng triệu bản ghi.
  - Index #2 biến quy tắc `FORBID`/`REPLACE` thành ràng buộc DB, nên hai request đồng thời không thể cùng tạo execution active.

### Bảng `execution_steps` & `execution_logs`
```sql
-- Xem chi tiết các bước của 1 execution
CREATE INDEX idx_execution_steps_exec
    ON execution_steps (execution_id, started_at ASC);

-- Xem log theo thứ tự thời gian / ID tăng dần của 1 execution
CREATE INDEX idx_execution_logs_exec_id
    ON execution_logs (execution_id, id ASC);
```

### Bảng `secrets` & `event_outbox`
```sql
-- Mỗi user chỉ có một secret cho mỗi tên (tra cứu khi resolve ${secret:<name>})
CREATE UNIQUE INDEX uq_secrets_user_name
    ON secrets (user_id, name);

-- Dispatcher quét event chưa phát, theo thứ tự id
CREATE INDEX idx_event_outbox_pending
    ON event_outbox (processed_at, id);
```
- **Lý do:** `event_outbox` được đọc theo lô `WHERE processed_at IS NULL ORDER BY id`; index composite cho phép lấy nhanh phần chưa xử lý.

---

## 2. Kiểm chứng hiệu năng (Phase 3–6)

- Luôn kiểm tra truy vấn thực tế bằng `EXPLAIN (ANALYZE, BUFFERS)` với dữ liệu giả lập tối thiểu 50.000–100.000 bản ghi `executions`.
- Mục tiêu: Các truy vấn Worker poll, Scheduler quét lịch và Execution History phải dùng **Index Scan** (hoặc **Index Only Scan**), không rơi về `Seq Scan`.
- Theo dõi `pg_stat_user_indexes` để xóa các index không được dùng (`idx_scan = 0`) nhằm giảm chi phí ghi.
