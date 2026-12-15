-- AlterTable
ALTER TABLE "schedules" ADD COLUMN     "deleted_at" TIMESTAMPTZ,
ADD COLUMN     "misfire_policy" VARCHAR(10) NOT NULL DEFAULT 'RUN_ONCE';

-- AlterTable
ALTER TABLE "users" ADD COLUMN     "timezone" VARCHAR(64) NOT NULL DEFAULT 'UTC';

-- ADR-009: CHECK cho misfire_policy và mở rộng trạng thái execution thêm SKIPPED
ALTER TABLE "schedules"
  ADD CONSTRAINT "schedules_misfire_policy_check"
  CHECK ("misfire_policy" IN ('SKIP', 'RUN_ONCE'));

ALTER TABLE "executions" DROP CONSTRAINT "executions_status_check";
ALTER TABLE "executions"
  ADD CONSTRAINT "executions_status_check"
  CHECK ("status" IN ('PENDING', 'RUNNING', 'SUCCEEDED', 'FAILED', 'SKIPPED', 'CANCELLED'));
