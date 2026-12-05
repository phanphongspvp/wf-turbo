# Database Schema Specification — V1 (PostgreSQL)

**Mục đích:** Đặc tả chi tiết 7 bảng cốt lõi cho phiên bản V1 (dùng làm đầu vào trực tiếp để viết `prisma/schema.prisma` ở Phase 3).
**Liên quan:** [erd.md](./erd.md), [indexing-strategy.md](./indexing-strategy.md), [ADR-002](../adr/002-database-choice.md).

---

## 1. Quy ước chung

- **Timestamp:** Luôn dùng `TIMESTAMPTZ` (lưu UTC, tránh lệch múi giờ).
- **Primary Key:** Dùng `UUID` cho các thực thể nghiệp vụ; riêng `execution_logs` dùng `BIGSERIAL` để tối ưu ghi tuần tự và sắp xếp nhanh.
- **Enum / Trạng thái:** Dùng `VARCHAR` kèm `CHECK` constraint (hoặc Prisma Enum) để dễ thêm trạng thái mới khi nâng cấp.
- **Soft Delete:** Chỉ áp dụng trên `workflows` (`deleted_at`) để bảo toàn toàn bộ lịch sử thực thi.

---

## 2. Định nghĩa SQL (DDL tham chiếu)

### 2.1. `users` (Module: `Auth`)
```sql
CREATE TABLE users (
    id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    email         VARCHAR(255) NOT NULL UNIQUE,
    password_hash VARCHAR(255) NOT NULL,
    created_at    TIMESTAMPTZ  NOT NULL DEFAULT NOW(),
    updated_at    TIMESTAMPTZ  NOT NULL DEFAULT NOW()
);
```

### 2.2. `workflows` (Module: `Workflow`)
```sql
CREATE TABLE workflows (
    id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id     UUID         NOT NULL REFERENCES users(id),
    name        VARCHAR(150) NOT NULL,
    description TEXT,
    version     INT          NOT NULL DEFAULT 1,
    is_active   BOOLEAN      NOT NULL DEFAULT TRUE,
    deleted_at  TIMESTAMPTZ  NULL,
    created_at  TIMESTAMPTZ  NOT NULL DEFAULT NOW(),
    updated_at  TIMESTAMPTZ  NOT NULL DEFAULT NOW()
);
```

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

### 2.4. `schedules` (Module: `Schedule`)
```sql
CREATE TABLE schedules (
    id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    workflow_id UUID        NOT NULL REFERENCES workflows(id),
    cron_expr   VARCHAR(100) NOT NULL,
    timezone    VARCHAR(64) NOT NULL DEFAULT 'UTC',
    is_active   BOOLEAN     NOT NULL DEFAULT TRUE,
    next_run_at TIMESTAMPTZ NOT NULL,
    last_run_at TIMESTAMPTZ NULL,
    created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at  TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
```

### 2.5. `executions` (Module: `Execution`)
```sql
CREATE TABLE executions (
    id                UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    workflow_id       UUID        NOT NULL REFERENCES workflows(id),
    schedule_id       UUID        NULL REFERENCES schedules(id),
    scheduled_at      TIMESTAMPTZ NULL,
    trigger_type      VARCHAR(20) NOT NULL CHECK (trigger_type IN ('manual', 'schedule', 'retry')),
    status            VARCHAR(20) NOT NULL CHECK (status IN ('PENDING', 'RUNNING', 'SUCCEEDED', 'FAILED', 'CANCELLED')),
    workflow_snapshot JSONB       NOT NULL,
    workflow_version  INT         NOT NULL,
    attempts          INT         NOT NULL DEFAULT 0,
    max_attempts      INT         NOT NULL DEFAULT 3,
    next_retry_at     TIMESTAMPTZ NULL,
    locked_at         TIMESTAMPTZ NULL,
    started_at        TIMESTAMPTZ NULL,
    finished_at       TIMESTAMPTZ NULL,
    error_message     TEXT        NULL,
    lock_version      INT         NOT NULL DEFAULT 0,
    created_at        TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at        TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
```
- **Chống Duplicate Execution:** Partial unique index trên `(schedule_id, scheduled_at) WHERE schedule_id IS NOT NULL` (xem [indexing-strategy.md](./indexing-strategy.md)).
- **Chống Lost Update:** Dùng `lock_version` + điều kiện `status` trong `WHERE` (Optimistic Locking).
- **V1 Queue:** Worker lấy job bằng `SELECT ... FOR UPDATE SKIP LOCKED` và cập nhật `status = 'RUNNING', locked_at = NOW()`.

### 2.6. `execution_steps` (Module: `Execution`)
```sql
CREATE TABLE execution_steps (
    id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    execution_id  UUID        NOT NULL REFERENCES executions(id) ON DELETE CASCADE,
    step_key      VARCHAR(80) NOT NULL,
    step_type     VARCHAR(32) NOT NULL,
    status        VARCHAR(20) NOT NULL CHECK (status IN ('PENDING', 'RUNNING', 'SUCCEEDED', 'FAILED', 'SKIPPED')),
    input         JSONB       NULL,
    output        JSONB       NULL,
    error_message TEXT        NULL,
    started_at    TIMESTAMPTZ NULL,
    finished_at   TIMESTAMPTZ NULL
);
```

### 2.7. `execution_logs` (Module: `Execution`)
```sql
CREATE TABLE execution_logs (
    id                BIGSERIAL PRIMARY KEY,
    execution_id      UUID        NOT NULL REFERENCES executions(id) ON DELETE CASCADE,
    execution_step_id UUID        NULL REFERENCES execution_steps(id) ON DELETE SET NULL,
    level             VARCHAR(10) NOT NULL CHECK (level IN ('INFO', 'WARN', 'ERROR')),
    message           TEXT        NOT NULL,
    metadata          JSONB       NULL,
    created_at        TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
```
