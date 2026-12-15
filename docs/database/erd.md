# Entity Relationship Diagram (ERD) — V1

**Phạm vi:** 9 bảng của phiên bản V1 của **Personal Workflow & Job Automation Platform** (PostgreSQL), phản ánh đúng `prisma/schema.prisma` và các migration đã áp dụng.

```mermaid
erDiagram
    users ||--o{ workflows : "owns"
    users ||--o{ secrets : "owns"
    workflows ||--o{ workflow_steps : "defines"
    workflows ||--o{ schedules : "has"
    workflows ||--o{ executions : "runs_as"
    schedules |o--o{ executions : "triggers"
    executions ||--o{ execution_steps : "records"
    executions ||--o{ execution_logs : "emits"
    execution_steps |o--o{ execution_logs : "emits"

    users {
        uuid id PK
        varchar email UK
        varchar password_hash
        varchar timezone
        timestamptz created_at
        timestamptz updated_at
    }

    workflows {
        uuid id PK
        uuid user_id FK
        varchar name
        text description
        int version
        boolean is_active
        varchar concurrency_policy
        timestamptz deleted_at
        timestamptz created_at
        timestamptz updated_at
    }

    workflow_steps {
        uuid id PK
        uuid workflow_id FK
        varchar step_key
        varchar type
        jsonb config
        varchar next_step_key
        varchar on_true_step_key
        varchar on_false_step_key
        int position
        timestamptz created_at
        timestamptz updated_at
    }

    schedules {
        uuid id PK
        uuid workflow_id FK
        varchar cron_expr
        varchar timezone
        varchar misfire_policy
        boolean is_active
        timestamptz next_run_at
        timestamptz last_run_at
        timestamptz deleted_at
        timestamptz created_at
        timestamptz updated_at
    }

    executions {
        uuid id PK
        uuid workflow_id FK
        uuid schedule_id FK
        timestamptz scheduled_at
        varchar idempotency_key
        varchar trigger_type
        varchar status
        jsonb workflow_snapshot
        int workflow_version
        varchar concurrency_policy
        int attempts
        int failure_count
        int max_attempts
        timestamptz next_retry_at
        timestamptz locked_at
        timestamptz started_at
        timestamptz finished_at
        text error_message
        int lock_version
        timestamptz created_at
        timestamptz updated_at
    }

    execution_steps {
        uuid id PK
        uuid execution_id FK
        varchar step_key
        varchar step_type
        varchar status
        jsonb input
        jsonb output
        text error_message
        int attempt
        timestamptz started_at
        timestamptz finished_at
    }

    execution_logs {
        bigserial id PK
        uuid execution_id FK
        uuid execution_step_id FK
        varchar level
        text message
        jsonb metadata
        timestamptz created_at
    }

    secrets {
        uuid id PK
        uuid user_id FK
        varchar name
        text ciphertext
        varchar iv
        varchar tag
        int key_version
        timestamptz created_at
        timestamptz updated_at
    }

    event_outbox {
        bigserial id PK
        varchar topic
        jsonb payload
        int attempts
        timestamptz created_at
        timestamptz processed_at
    }
```

---

## Ràng buộc nghiệp vụ quan trọng trên ERD

1. **Sở hữu dữ liệu theo module:**
   - `Auth`: `users`
   - `Workflow`: `workflows`, `workflow_steps`
   - `Schedule`: `schedules`
   - `Execution`: `executions`, `execution_steps`, `execution_logs`
   - `Secret`: `secrets` (ADR-006)
   - Hạ tầng dùng chung: `event_outbox` (ADR-008, `shared/events`)
2. **Chống trùng bước trong cùng Workflow:** `UNIQUE (workflow_id, step_key)` trên `workflow_steps`.
3. **Chống Duplicate Execution từ Scheduler:** `UNIQUE (schedule_id, scheduled_at)` (partial unique index khi `schedule_id IS NOT NULL`) trên `executions`; trạng thái `SKIPPED` cũng là trạng thái kết thúc và không retry được.
4. **Chống chạy chồng theo concurrency policy:** partial unique index `uq_executions_active_per_workflow` trên `workflow_id` khi `status IN ('PENDING','RUNNING')` và `concurrency_policy IN ('FORBID','REPLACE')` (ADR-003).
5. **Chống tạo trùng khi client retry:** `UNIQUE (workflow_id, idempotency_key)` trên `executions`.
6. **Bảo toàn lịch sử thực thi:**
   - `workflows` dùng **soft delete** (`deleted_at`), không `ON DELETE CASCADE` xuống `executions`.
   - `execution_steps` / `execution_logs` tham chiếu `executions` bằng `ON DELETE RESTRICT`.
   - `executions` lưu `workflow_snapshot` (`JSONB`) tại thời điểm khởi tạo để tách biệt với các chỉnh sửa sau này.
7. **Trường phục vụ V1 Postgres Queue:** `status`, `attempts`, `failure_count`, `max_attempts`, `next_retry_at`, `locked_at` trên `executions` (đóng gói trong tầng infrastructure của module `Execution` theo [ADR-002](../adr/002-database-choice.md), [ADR-007](../adr/007-retry-policy.md)).
