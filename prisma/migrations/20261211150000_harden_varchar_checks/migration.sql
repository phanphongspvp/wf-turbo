-- #24: bỏ index trùng idx_workflows_user_created (bản non-partial).
-- idx_workflows_user_active (WHERE deleted_at IS NULL) đã phủ truy vấn list workflow của user.
DROP INDEX IF EXISTS "idx_workflows_user_created";

-- #23: CHECK cho cột VARCHAR trạng thái/loại/policy (Prisma schema không mô tả được CHECK).
-- Giá trị hợp lệ khớp enum trong domain và Zod schema.
ALTER TABLE "workflows"
  ADD CONSTRAINT "workflows_concurrency_policy_check"
  CHECK ("concurrency_policy" IN ('ALLOW', 'FORBID', 'REPLACE'));

ALTER TABLE "workflow_steps"
  ADD CONSTRAINT "workflow_steps_type_check"
  CHECK ("type" IN ('http', 'condition', 'delay'));

ALTER TABLE "executions"
  ADD CONSTRAINT "executions_status_check"
  CHECK ("status" IN ('PENDING', 'RUNNING', 'SUCCEEDED', 'FAILED', 'CANCELLED')),
  ADD CONSTRAINT "executions_trigger_type_check"
  CHECK ("trigger_type" IN ('manual', 'schedule', 'retry')),
  ADD CONSTRAINT "executions_concurrency_policy_check"
  CHECK ("concurrency_policy" IN ('ALLOW', 'FORBID', 'REPLACE'));

ALTER TABLE "execution_steps"
  ADD CONSTRAINT "execution_steps_status_check"
  CHECK ("status" IN ('PENDING', 'RUNNING', 'SUCCEEDED', 'FAILED', 'SKIPPED', 'CANCELLED')),
  ADD CONSTRAINT "execution_steps_step_type_check"
  CHECK ("step_type" IN ('http', 'condition', 'delay'));
