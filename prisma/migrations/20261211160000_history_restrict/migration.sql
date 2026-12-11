-- #25: AGENTS.md §3.2 — không ON DELETE CASCADE vào dữ liệu lịch sử.
-- Xóa một execution không còn tự xóa execution_steps/execution_logs; phải dọn tường minh.

ALTER TABLE "execution_steps" DROP CONSTRAINT "execution_steps_execution_id_fkey";
ALTER TABLE "execution_steps"
  ADD CONSTRAINT "execution_steps_execution_id_fkey"
  FOREIGN KEY ("execution_id") REFERENCES "executions"("id")
  ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "execution_logs" DROP CONSTRAINT "execution_logs_execution_id_fkey";
ALTER TABLE "execution_logs"
  ADD CONSTRAINT "execution_logs_execution_id_fkey"
  FOREIGN KEY ("execution_id") REFERENCES "executions"("id")
  ON DELETE RESTRICT ON UPDATE CASCADE;
