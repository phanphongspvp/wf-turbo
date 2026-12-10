-- ADR-003: Concurrency Policy theo từng workflow (ALLOW | FORBID | REPLACE)

-- Workflow mới và workflow có sẵn mặc định FORBID
ALTER TABLE "workflows" ADD COLUMN "concurrency_policy" VARCHAR(10) NOT NULL DEFAULT 'FORBID';

-- Execution chụp policy lúc trigger. Row cũ được tạo theo luật V1 (cho chạy chồng)
-- nên backfill 'ALLOW' để không vi phạm unique index bên dưới; bỏ DEFAULT để code
-- luôn phải ghi giá trị tường minh cho row mới.
ALTER TABLE "executions" ADD COLUMN "concurrency_policy" VARCHAR(10) NOT NULL DEFAULT 'ALLOW';
ALTER TABLE "executions" ALTER COLUMN "concurrency_policy" DROP DEFAULT;

-- Mỗi workflow có tối đa 1 execution hoạt động khi policy là FORBID/REPLACE.
-- Ràng buộc đặt ở DB để chặn race giữa các request đồng thời.
CREATE UNIQUE INDEX uq_executions_active_per_workflow
    ON executions (workflow_id)
    WHERE status IN ('PENDING', 'RUNNING')
      AND concurrency_policy IN ('FORBID', 'REPLACE');
