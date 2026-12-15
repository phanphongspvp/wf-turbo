# Database Schema Specification — V1 (PostgreSQL)

**Mục đích:** Đặc tả chi tiết 9 bảng của phiên bản V1. Source of truth là `prisma/schema.prisma` + các file trong `prisma/migrations/`; tài liệu này dùng để học và review thiết kế.
**Liên quan:** [erd.md](./erd.md), [indexing-strategy.md](./indexing-strategy.md), [migration-strategy.md](./migration-strategy.md), [ADR-002](../adr/002-database-choice.md), [ADR-008](../adr/008-transactional-outbox-events.md).

---

## 1. Quy ước chung

- **Timestamp:** Luôn dùng `TIMESTAMPTZ` (lưu UTC, tránh lệch múi giờ).
- **Primary Key:** Dùng `UUID` cho các thực thể nghiệp vụ; riêng `execution_logs` và `event_outbox` dùng `BIGSERIAL` để tối ưu ghi tuần tự và sắp xếp nhanh.
- **Enum / Trạng thái:** Dùng `VARCHAR` kèm `CHECK` constraint (hoặc Prisma Enum) để dễ thêm trạng thái mới khi nâng cấp.
- **Soft Delete:** Áp dụng trên `workflows` và `schedules` (`deleted_at`) để bảo toàn toàn bộ lịch sử thực thi.
- **Lịch sử không bị xóa dây chuyền:** `execution_steps` / `execution_logs` tham chiếu `executions` bằng `ON DELETE RESTRICT` (đã sửa từ `CASCADE`), trong khi `workflow_steps` vẫn `CASCADE` theo `workflows` vì là phần định nghĩa.

---

## 2. Định nghĩa SQL (DDL tham chiếu)

### 2.1. `users` (Module: `Auth`)
```sql
CREATE TABLE users (
    id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    email         VARCHAR(255) NOT NULL UNIQUE,
    password_hash VARCHAR(255) NOT NULL,
    timezone      VARCHAR(64)  NOT NULL DEFAULT 'UTC',
    created_at    TIMESTAMPTZ  NOT NULL DEFAULT NOW(),
    updated_at    TIMESTAMPTZ  NOT NULL DEFAULT NOW()
);
```

### 2.2. `workflows` (Module: `Workflow`)
```sql
CREATE TABLE workflows (
    id                 UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id            UUID         NOT NULL REFERENCES users(id),
    name               VARCHAR(150) NOT NULL,
    description        TEXT,
    version            INT          NOT NULL DEFAULT 1,
    is_active          BOOLEAN      NOT NULL DEFAULT TRUE,
    concurrency_policy VARCHAR(10)  NOT NULL DEFAULT 'FORBID'
                       CHECK (concurrency_policy IN ('ALLOW', 'FORBID', 'REPLACE')),
    deleted_at         TIMESTAMPTZ  NULL,
    created_at         TIMESTAMPTZ  NOT NULL DEFAULT NOW(),
    updated_at         TIMESTAMPTZ  NOT NULL DEFAULT NOW()
);
```
- `concurrency_policy` (ADR-003): quyết định hành vi khi trigger lúc đang có execution chạy.

### 2.3. `workflow_steps` (Module: `Workflow`)
```sql
CREATE TABLE workflow_steps (
    id                UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    workflow_id       UUID        NOT NULL REFERENCES workflows(id) ON DELETE CASCADE,
    step_key          VARCHAR(80) NOT NULL,
    type              VARCHAR(32) NOT NULL CHECK (type IN ('http', 'condition', 'delay')),
    config            JSONB       NOT NULL,
    next_step_key     VARCHAR(80) NULL,
    on_true_step_key  VARCHAR(80) NULL,
    on_false_step_key VARCHAR(80) NULL,
    position          INT         NOT NULL DEFAULT 0,
    created_at        TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at        TIMESTAMPTZ NOT NULL DEFAULT NOW(),

    CONSTRAINT uq_workflow_steps_key UNIQUE (workflow_id, step_key)
);
```
- `config` được validate chặt ở tầng Application bằng Zod Discriminated Union theo từng `type`.
- Số bước tối đa 100 (khớp `MAX_STEPS_PER_RUN` của runner).

### 2.4. `schedules` (Module: `Schedule`)
```sql
CREATE TABLE schedules (
    id             UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    workflow_id    UUID         NOT NULL REFERENCES workflows(id),
    cron_expr      VARCHAR(100) NOT NULL,
    timezone       VARCHAR(64)  NOT NULL DEFAULT 'UTC',
    misfire_policy VARCHAR(10)  NOT NULL DEFAULT 'RUN_ONCE'
                   CHECK (misfire_policy IN ('SKIP', 'RUN_ONCE')),
    is_active      BOOLEAN      NOT NULL DEFAULT TRUE,
    next_run_at    TIMESTAMPTZ  NOT NULL,
    last_run_at    TIMESTAMPTZ  NULL,
    deleted_at     TIMESTAMPTZ  NULL,
    created_at     TIMESTAMPTZ  NOT NULL DEFAULT NOW(),
    updated_at     TIMESTAMPTZ  NOT NULL DEFAULT NOW()
);
```
- `timezone` là IANA name chép từ `users.timezone` lúc tạo lịch (ADR-009).
- `misfire_policy`: `SKIP` bỏ toàn bộ lần lỡ; `RUN_ONCE` chạy bù lần gần nhất, các lần trước gộp 1 dòng `SKIPPED`.
- Xóa lịch là xóa mềm (`deleted_at` + `is_active = false`); lịch sử execution vẫn giữ `schedule_id`.

### 2.5. `executions` (Module: `Execution` — kiêm V1 job queue)
```sql
CREATE TABLE executions (
    id                 UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    workflow_id        UUID        NOT NULL REFERENCES workflows(id) ON DELETE RESTRICT,
    schedule_id        UUID        NULL REFERENCES schedules(id) ON DELETE SET NULL,
    scheduled_at       TIMESTAMPTZ NULL,
    idempotency_key    VARCHAR(100) NULL,
    trigger_type       VARCHAR(20) NOT NULL CHECK (trigger_type IN ('manual', 'schedule', 'retry')),
    status             VARCHAR(20) NOT NULL CHECK (status IN ('PENDING', 'RUNNING', 'SUCCEEDED', 'FAILED', 'SKIPPED', 'CANCELLED')),
    workflow_snapshot  JSONB       NOT NULL,
    workflow_version   INT         NOT NULL,
    concurrency_policy VARCHAR(10) NOT NULL CHECK (concurrency_policy IN ('ALLOW', 'FORBID', 'REPLACE')),
    attempts           INT         NOT NULL DEFAULT 0,
    failure_count      INT         NOT NULL DEFAULT 0,
    max_attempts       INT         NOT NULL DEFAULT 3,
    next_retry_at      TIMESTAMPTZ NULL,
    locked_at          TIMESTAMPTZ NULL,
    started_at         TIMESTAMPTZ NULL,
    finished_at        TIMESTAMPTZ NULL,
    error_message      TEXT        NULL,
    lock_version       INT         NOT NULL DEFAULT 0,
    created_at         TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at         TIMESTAMPTZ NOT NULL DEFAULT NOW(),

    CONSTRAINT uq_executions_idempotency UNIQUE (workflow_id, idempotency_key)
);
```
- **Chống Duplicate Execution:** Partial unique index trên `(schedule_id, scheduled_at) WHERE schedule_id IS NOT NULL`.
- **Chống chạy chồng (ADR-003):** Partial unique index `uq_executions_active_per_workflow` trên `workflow_id` khi `status IN ('PENDING','RUNNING') AND concurrency_policy IN ('FORBID','REPLACE')`.
- **Chống Lost Update:** Dùng `lock_version` + điều kiện `status` trong `WHERE` (Optimistic Locking).
- **V1 Queue:** Worker lấy job bằng `SELECT ... FOR UPDATE SKIP LOCKED` và cập nhật `status = 'RUNNING', locked_at = NOW()`.
- **Retry (ADR-007):** `attempts` là số lượt chạy; `failure_count` là số lần lỗi thật (không tăng khi job bị trả lại do worker shutdown); `next_retry_at` là mốc backoff.
- **`SKIPPED` (ADR-009):** trạng thái kết thúc cho lần hẹn bị lỡ hoặc bị `FORBID` chặn; lý do lưu `error_message`; worker không nhặt và không retry được.

### 2.6. `execution_steps` (Module: `Execution`)
```sql
CREATE TABLE execution_steps (
    id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    execution_id  UUID        NOT NULL REFERENCES executions(id) ON DELETE RESTRICT,
    step_key      VARCHAR(80) NOT NULL,
    step_type     VARCHAR(32) NOT NULL CHECK (step_type IN ('http', 'condition', 'delay')),
    status        VARCHAR(20) NOT NULL
                  CHECK (status IN ('PENDING', 'RUNNING', 'SUCCEEDED', 'FAILED', 'SKIPPED', 'CANCELLED')),
    input         JSONB       NULL,
    output        JSONB       NULL,
    error_message TEXT        NULL,
    attempt       INT         NOT NULL DEFAULT 1,
    started_at    TIMESTAMPTZ NULL,
    finished_at   TIMESTAMPTZ NULL
);
```
- `attempt` cho biết bước thuộc lượt chạy nào (khi worker shutdown, execution chạy lại ở lượt sau — ADR-004).
- `CANCELLED` dùng khi execution bị hủy hoặc bị `REPLACE` (ADR-003 §7).

### 2.7. `execution_logs` (Module: `Execution`)
```sql
CREATE TABLE execution_logs (
    id                BIGSERIAL PRIMARY KEY,
    execution_id      UUID        NOT NULL REFERENCES executions(id) ON DELETE RESTRICT,
    execution_step_id UUID        NULL REFERENCES execution_steps(id) ON DELETE SET NULL,
    level             VARCHAR(10) NOT NULL CHECK (level IN ('INFO', 'WARN', 'ERROR')),
    message           TEXT        NOT NULL,
    metadata          JSONB       NULL,
    created_at        TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
```

### 2.8. `secrets` (Module: `Secret`, ADR-006)
```sql
CREATE TABLE secrets (
    id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id     UUID        NOT NULL REFERENCES users(id),
    name        VARCHAR(80) NOT NULL,
    ciphertext  TEXT        NOT NULL,
    iv          VARCHAR(64) NOT NULL,
    tag         VARCHAR(64) NOT NULL,
    key_version INT         NOT NULL DEFAULT 1,
    created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),

    CONSTRAINT uq_secrets_user_name UNIQUE (user_id, name)
);
```
- Giá trị được mã hóa AES-256-GCM bằng `SECRETS_MASTER_KEY`; API không bao giờ trả `ciphertext`.
- Bước HTTP tham chiếu `${secret:<name>}` trong header; plaintext chỉ tồn tại trong RAM lúc chạy.

### 2.9. `event_outbox` (Hạ tầng `shared/events`, ADR-008)
```sql
CREATE TABLE event_outbox (
    id           BIGSERIAL PRIMARY KEY,
    topic        VARCHAR(100) NOT NULL,
    payload      JSONB        NOT NULL,
    attempts     INT          NOT NULL DEFAULT 0,
    created_at   TIMESTAMPTZ  NOT NULL DEFAULT NOW(),
    processed_at TIMESTAMPTZ  NULL
);
```
- Event được ghi **cùng transaction** với thay đổi nghiệp vụ (transactional outbox), sau đó dispatcher trong API process phát lên event bus nội bộ.

---

## 3. Tổng hợp ràng buộc quan trọng

| Ràng buộc | Bảng | Mục đích |
|---|---|---|
| `uq_workflow_steps_key` | `workflow_steps` | Không trùng `step_key` trong một workflow |
| `uq_executions_idempotency` | `executions` | Một `Idempotency-Key` chỉ tạo một execution cho mỗi workflow |
| `uq_executions_schedule_slot` | `executions` | Scheduler không tạo trùng execution cho cùng `(schedule_id, scheduled_at)` |
| `uq_executions_active_per_workflow` | `executions` | Enforce `FORBID` / `REPLACE` ở tầng DB, chống race condition |
| `uq_secrets_user_name` | `secrets` | Mỗi user có tối đa một secret cho mỗi tên |
| `ON DELETE RESTRICT` | `executions`, `execution_steps`, `execution_logs` | Không xóa dây chuyền lịch sử thực thi |
