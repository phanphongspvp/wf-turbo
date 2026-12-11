-- ADR-007: tách số lần lỗi khỏi số lượt chạy
ALTER TABLE "executions" ADD COLUMN "failure_count" INTEGER NOT NULL DEFAULT 0;
