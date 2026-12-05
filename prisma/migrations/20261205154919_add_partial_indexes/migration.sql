-- Partial Indexes theo docs/database/indexing-strategy.md

-- 1. Danh sách workflow chưa bị soft-delete của user
CREATE INDEX idx_workflows_user_active
    ON workflows (user_id, created_at DESC)
    WHERE deleted_at IS NULL;

-- 2. Scheduler quét các lịch đang bật đến hạn
CREATE INDEX idx_schedules_due
    ON schedules (next_run_at ASC)
    WHERE is_active = TRUE;

-- 3. Chống Duplicate Execution từ Scheduler
CREATE UNIQUE INDEX uq_executions_schedule_slot
    ON executions (schedule_id, scheduled_at)
    WHERE schedule_id IS NOT NULL;

-- 4. V1 Worker Queue: poll job PENDING đến hạn chạy/retry
CREATE INDEX idx_executions_pending_queue
    ON executions (next_retry_at ASC NULLS FIRST, created_at ASC)
    WHERE status = 'PENDING';

-- 5. Reconciler: phát hiện job bị kẹt ở RUNNING
CREATE INDEX idx_executions_stuck_running
    ON executions (locked_at ASC)
    WHERE status = 'RUNNING';
