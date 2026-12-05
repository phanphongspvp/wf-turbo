# Entity Relationship Diagram (ERD) — V1

**Phạm vi:** 7 bảng cốt lõi cho phiên bản V1 của **Personal Workflow & Job Automation Platform** (PostgreSQL).

```mermaid
erDiagram
    users ||--o{ workflows : "owns"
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
        boolean is_active
        timestamptz next_run_at
        timestamptz last_run_at
        timestamptz created_at
        timestamptz updated_at
    }

    executions {
        uuid id PK
        uuid workflow_id FK
        uuid schedule_id FK
        timestamptz scheduled_at
        varchar trigger_type
        varchar status
        jsonb workflow_snapshot
        int workflow_version
        int attempts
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
```

---

## Ràng buộc nghiệp vụ quan trọng trên ERD

1. **Sở hữu dữ liệu theo module:**
   - `Auth`: `users`
   - `Workflow`: `workflows`, `workflow_steps`
   - `Schedule`: `schedules`
   - `Execution`: `executions`, `execution_steps`, `execution_logs`
2. **Chống trùng bước trong cùng Workflow:** `UNIQUE (workflow_id, step_key)` trên `workflow_steps`.
3. **Chống Duplicate Execution từ Scheduler:** `UNIQUE (schedule_id, scheduled_at)` (partial unique index khi `schedule_id IS NOT NULL`) trên `executions`.
4. **Bảo toàn lịch sử thực thi:**
   - `workflows` dùng **soft delete** (`deleted_at`), không `ON DELETE CASCADE` xuống `executions`.
   - `executions` lưu `workflow_snapshot` (`JSONB`) tại thời điểm khởi tạo để tách biệt với các chỉnh sửa sau này.
5. **Trường phục vụ V1 Postgres Queue:** `status`, `attempts`, `max_attempts`, `next_retry_at`, `locked_at` trên `executions` (sẽ được đóng gói trong tầng infrastructure của module `Execution` theo [ADR-002](../adr/002-database-choice.md)).
