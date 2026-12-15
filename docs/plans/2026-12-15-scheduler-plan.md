# Scheduler (cron) — Implementation Plan

> Thực thi bằng skill `executing-plans`. Bước dùng checkbox `- [ ]`.

**Goal:** Triển khai scheduler cron Phase 4C theo design/ADR-009: schema, domain `SKIPPED`, croner, timezone tài khoản, API lịch, use-case tạo execution từ lịch, process scheduler, web & tài liệu.
**Design/ADR:** [design](./2026-12-15-scheduler-design.md), [ADR-009](../adr/009-scheduler.md)
**Architecture:** Modular monolith thuần ADR-001: `auth` sở hữu `users.timezone`, `schedule` sở hữu bảng `schedules` + tính cron bằng croner, `execution` sở hữu commercial use-case tạo/skip execution từ slot, `entrypoints/scheduler.ts` là composition root giữ advisory lock theo vòng quét.

## Global Constraints

- Domain `execution/domain/` là TS thuần: không `@prisma/client`, `fastify`, I/O.
- Mọi import chéo module chỉ qua `index.ts`; không query trực tiếp bảng module khác.
- API lỗi theo `{ error: { code, message, details?, requestId } }`; tài nguyên người khác/đã xóa → 404.
- Không `ON DELETE CASCADE` vào `executions`, `execution_steps`, `execution_logs`; xóa lịch là xóa mềm.
- Migration chỉ qua Prisma Migrate; mọi schema đổi gói trong một migration G1.
- Cron chỉ nhận 5 trường (6 trường → 400); `misfirePolicy` mặc định `RUN_ONCE`; tối đa 10 lịch chưa xóa/workflow, chống race bằng khóa tuần tự hóa.
- `execution/domain/` quyết định trạng thái kết thúc: `SKIPPED` không retry/cancel, worker không nhặt.
- Không thêm warning oxlint, không tăng `.tech-debt.json`.

## Review Focus

- Hai request tạo lịch song song khi đã có 9 lịch → đúng 10 lịch, request thứ 11 nhận 422 (advisory lock theo workflow).
- Hai scheduler tick song song cùng lúc → advisory lock chỉ cho một vòng, unique `(schedule_id, scheduled_at)` chốt đúng 1 execution.
- Crash sau khi tạo execution nhưng trước khi dời `next_run_at` → vòng sau thấy `DUPLICATE_SLOT`, không tạo thêm, vẫn dời lịch.
- DST `America/New_York`: spring-forward giờ cố định chạy 03:00; fall-back giờ cố định 1 lần, interval `*/5` chạy cả 2 lượt.
- SIGTERM scheduler: đang trong vòng tick thì làm xong rồi thoát; không nhặt lịch mới sau khi dừng.

---

### Task 1 (G1): Mutation schema + migration + docs DB

**Files:**
- Modify: `prisma/schema.prisma` (`User.timezone`, `Schedule.misfirePolicy/deletedAt`)
- Create: `prisma/migrations/<timestamp>_scheduler/migration.sql`
- Modify: `docs/database/schema.md`, `docs/database/erd.md`

**Interfaces:**
- `User.timezone String @default("UTC") @db.VarChar(64)`
- `Schedule.misfirePolicy String @default("RUN_ONCE") @map("misfire_policy") @db.VarChar(10)`
- `Schedule.deletedAt DateTime? @map("deleted_at") @db.Timestamptz()`
- CHECK `schedules_misfire_policy_check`; CHECK `executions_status_check` thêm `'SKIPPED'`.

- [x] **Step 1:** Sửa schema → chạy `npm run db:migrate -- --name scheduler` → đọc SQL, bổ sung CHECK/backfill nếu Prisma chưa sinh.
- [x] **Step 2:** `npm run db:generate`; chạy `npx prisma migrate status`.
- [x] **Step 3:** Cập nhật `schema.md`, `erd.md`.
- [x] **Step 4:** Commit `feat: add scheduler schema fields and SKIPPED status (G1)`.

### Task 2 (G2): `SKIPPED` trong domain execution

**Files:**
- Modify: `src/modules/execution/domain/execution-types.ts`, `domain/execution-state.ts`
- Modify: `src/modules/execution/infrastructure/execution.mapper.ts`, `http/execution.routes.ts`
- Test: `src/modules/execution/domain/execution-state.test.ts`, `infrastructure/execution.mapper.test.ts`, `application/execution.use-cases.test.ts`

**Interfaces:**
- `ExecutionStatus` thêm `'SKIPPED'`; `canRetryExecution`/`canCancelExecution` trả `false` cho `SKIPPED`; mapper parse `'SKIPPED'`; query status enum route nhận `SKIPPED`.
- Worker queue vẫn `WHERE status = 'PENDING'`.

- [x] **Step 1:** Viết test fail: `SKIPPED` không retry/cancel; mapper đọc `SKIPPED`; retry execution `SKIPPED` → 409.
- [x] **Step 2:** `npx vitest run <files>` → FAIL vì chưa có trạng thái/parse.
- [x] **Step 3:** Implement tối thiểu.
- [x] **Step 4:** `npx vitest run <files>` → PASS; `npm run build` → PASS.
- [x] **Step 5:** Commit `feat: support SKIPPED terminal execution status (G2)`.

### Task 3 (G3): Tính lịch bằng croner

**Files:**
- Modify: `package.json` (dependency `croner` v11)
- Create: `src/modules/schedule/schedule.cron.ts`
- Test: `src/modules/schedule/schedule.cron.test.ts`

**Interfaces:**
- `validateCronExpr(expr: string): void` ném lỗi khi không đúng 5 trường/không parse được.
- `validateTimezone(tz: string): void` dùng `Intl.DateTimeFormat`.
- `nextRunAfter(cronExpr: string, timezone: string, after: Date): Date` (strict > after).
- `listScheduleSlots(cronExpr: string, timezone: string, from: Date, to: Date, limit?: number): { slots: Date[]; truncated: boolean }`.

- [x] **Step 1:** Test fail AC1–AC4 (America/New_York DST 14/3/2027, 7/11/2027; Asia/Ho_Chi_Minh 08:00 → 01:00 UTC; cron 6 trường ném lỗi; timezone sai ném lỗi; list slots giới hạn/truncated).
- [x] **Step 2:** `npx vitest run src/modules/schedule/schedule.cron.test.ts` → FAIL.
- [x] **Step 3:** Cài `croner@^11`, implement với `Cron(..., { timezone, paused: true, mode: '5-part' })`, split 5 trường, giới hạn mặc định 1000 slot.
- [x] **Step 4:** Chạy lại → PASS.
- [x] **Step 5:** Commit `feat: calculate schedule runs with croner and DST (G3)`.

### Task 4 (G4): Timezone tài khoản

**Files:**
- Modify: `src/modules/auth/auth.schema.ts`, `auth.service.ts`, `auth.routes.ts`, `index.ts`
- Test: `src/modules/auth/auth.schema.test.ts`, `auth.service.test.ts`, new `auth.routes.test.ts`

**Interfaces:**
- `meUpdateSchema = z.object({ timezone: z.string().trim().min(1).max(64) })` refine IANA.
- `authService.getMe(userId): Promise<{ id, email, timezone }>`; `updateTimezone(userId, timezone)`; `getUserTimezone(userId): Promise<string>`.
- `GET /api/v1/me`, `PATCH /api/v1/me` (requireAuth).

- [x] **Step 1:** Test fail: PATCH timezone sai → 400; đúng → đổi; GET /me trả id/email/timezone; `getUserTimezone` đọc đúng.
- [x] **Step 2:** Chạy test → FAIL.
- [x] **Step 3:** Implement schema/service/routes/export.
- [x] **Step 4:** Chạy test → PASS.
- [x] **Step 5:** Commit `feat: add account timezone endpoints and lookup (G4)`.

### Task 5 (G5): API quản lý lịch

**Files:**
- Modify: `src/modules/schedule/schedule.service.ts`, `index.ts`, `src/entrypoints/api.ts`
- Create: `src/modules/schedule/schedule.routes.ts`
- Test: `src/modules/schedule/schedule.service.test.ts`, new `schedule.routes.test.ts` (hoặc integration)

**Interfaces:**
- `ScheduleDTO { id, workflowId, cronExpr, timezone, misfirePolicy, isActive, nextRunAt, lastRunAt, createdAt, updatedAt }`
- `scheduleService.createForWorkflow(userId, workflowId, { cronExpr, misfirePolicy? })` → transaction advisory lock theo workflow (`hashtextextended`), đếm <10 lịch `deletedAt=null` else 422 `SCHEDULE_LIMIT_EXCEEDED`, chép timezone từ `auth.getUserTimezone`.
- `listForWorkflow(userId, workflowId)`, `update(userId, scheduleId, input)` (đổi cron/bật lại → tính lại `nextRunAt` từ now), `remove(userId, scheduleId)` (soft delete + `isActive=false`).
- Routes: `POST/GET /workflows/:id/schedules`, `PATCH/DELETE /schedules/:id`.

- [x] **Step 1:** Test fail cho AC14–16: ownership/404, cron sai/6 trường 400, mặc định RUN_ONCE, lịch 11 + 2 request song song 422, soft delete ẩn + scheduler bỏ qua, timezone chép lúc tạo và PATCH không đổi lịch cũ, PATCH cron/bật lại đổi nextRunAt, đổi policy không đổi nextRunAt.
- [x] **Step 2:** Chạy test → FAIL.
- [x] **Step 3:** Implement service/routes/index/register.
- [x] **Step 4:** Chạy test → PASS.
- [x] **Step 5:** Commit `feat: schedule CRUD API with ownership and limit (G5)`.

### Task 6 (G6): Use-case tạo execution từ lịch

**Files:**
- Modify: `src/modules/execution/domain/execution-types.ts` (nếu cần), `application/ports.ts`, `application/execution.use-cases.ts`, `infrastructure/prisma-execution.repository.ts`, `index.ts`
- Test: `src/modules/execution/application/execution.use-cases.test.ts`, `infrastructure/prisma-execution.repository.test.ts` (hoặc integration)

**Interfaces:**
- `ScheduleExecutionOutcome = 'CREATED' | 'FORBIDDEN_BY_POLICY' | 'DUPLICATE_SLOT' | 'WORKFLOW_INACTIVE'`
- `createScheduledExecution({ workflowId, scheduleId, scheduledAt }): Promise<ScheduleExecutionOutcome>`
- `recordSkippedExecution({ workflowId, scheduleId, scheduledAt, reason }): Promise<ScheduleExecutionOutcome>`
- `ExecutionRepository.createScheduledPending(params)` returns `{ outcome: 'CREATED'; execution } | { outcome: 'DUPLICATE_SLOT' } | { outcome: 'FORBIDDEN_BY_POLICY' }`; `createScheduledSkipped(params)` returns `{ outcome: 'CREATED' | 'DUPLICATE_SLOT'; execution? }`.
- FORBID conflict → `FORBIDDEN_BY_POLICY` (không ném HTTP); REPLACE dùng transaction hủy active rồi tạo; trùng slot (mọi status) → `DUPLICATE_SLOT`; workflow inactive → `WORKFLOW_INACTIVE`; workflow missing → `NotFoundError` để scheduler tắt lịch.
- Skipped row: `status='SKIPPED'`, `triggerType='schedule'`, `scheduleId`, `scheduledAt`, `errorMessage=reason`, `finishedAt=now`, snapshot workflow.

- [x] **Step 1:** Test fail use-case đủ 4 outcome + record skipped với lý do (fake repo).
- [x] **Step 2:** Chạy test → FAIL.
- [x] **Step 3:** Implement ports/repo/use-cases.
- [x] **Step 4:** Chạy test → PASS.
- [x] **Step 5:** Commit `feat: create scheduled executions and skipped records via use case (G6)`.

### Task 7 (G7): Scheduler process

**Files:**
- Modify: `src/modules/schedule/schedule.service.ts` (`findDue`, `advance`, `deactivate`)
- Create: `src/entrypoints/scheduler-core.ts` (`runSchedulerTick`)
- Create: `src/entrypoints/scheduler.ts` (loop 5s, log, graceful shutdown SIGTERM/SIGINT)
- Modify: `package.json` (`dev:scheduler`, `start:scheduler`)
- Test: `src/entrypoints/scheduler.integration.test.ts` (integration DB thật, AC5–12)

**Interfaces:**
- `scheduleService.findDue(now, limit=50): Promise<DueScheduleDTO[]>` (isActive, deletedAt null, nextRunAt <= now, order nextRunAt asc, take limit)
- `scheduleService.advance(scheduleId, nextRunAt, lastRunAt)`; `scheduleService.deactivate(scheduleId)`.
- `runSchedulerTick(now?: Date): Promise<TickStats>`; mở transaction timeout 30s, `pg_try_advisory_xact_lock(SCHEDULER_LOCK_KEY)`, không lấy được → stats locked=false.
- Misfire threshold 5 phút; SKIP + overdue → 1 SKIPPED gộp toàn bộ; RUN_ONCE / trễ ≤5 phút → chạy latest + gộp older thành 1 SKIPPED; FORBID → SKIPPED lý do FORBID; workflow inactive → im lặng + advance; workflow missing → deactivate; soft-deleted lịch không nằm trong findDue; lý do gộp nêu số lần (hoặc "hơn N lần" khi truncated) + khoảng thời gian.
- Loop poll 5s, sleep interruptible, SIGTERM hoàn tất tick đang chạy rồi disconnect.

- [x] **Step 1:** Viết test fail AC5–12 (DB thật, `now` cố định kontrol).
- [x] **Step 2:** Chạy test → FAIL (chưa có API).
- [x] **Step 3:** Implement service + core + entrypoint + scripts.
- [x] **Step 4:** Chạy test → PASS; AC13 bổ sung kiểm worker không nhặt SKIPPED & retry 409.
- [x] **Step 5:** Commit `feat: add scheduler process with advisory lock and misfire handling (G7)`.

### Task 8 (G8): Web & tài liệu

**Files:**
- Modify: `web/src/api/types.ts`, `web/src/lib/format.ts`, `web/src/pages/ExecutionDetailPage.tsx` (badge + lý do `SKIPPED`)
- Modify: `docs/api/openapi.yaml`, `docs/api/features.md`, `docs/api/examples.md`, `docs/api/error-convention.md`
- Modify: `README.md`, `notes/phase-4/03-scheduling.md`
- Test: `npm run test:web` (và test web nếu thêm)

- [x] **Step 1:** Web: `ExecutionStatus` + `SKIPPED` color; chi tiết hiển thị "Lý do bỏ qua" khi SKIPPED.
- [x] **Step 2:** OpenAPI: `/me`, `/workflows/{id}/schedules`, `/schedules/{id}`, schema Schedule, status SKIPPED, lỗi `SCHEDULE_LIMIT_EXCEEDED`.
- [x] **Step 3:** features/examples/error-convention/README/notes cập nhật theo hiện trạng đã làm, trả lời 5 câu hỏi roadmap.
- [x] **Step 4:** `npm run test:web`, `npm run build:web` pass.
- [x] **Step 5:** Commit `docs: document scheduler API and update web for SKIPPED (G8)`.

### Task 9 (G9): Kiểm chứng & review

- [x] Chạy đủ: `npm run build`, `npm run lint`, `npm run debt:check`, `npm run techdebt:check`, `npm test`, `npm run test:web`.
- [x] Manual: chạy API + worker + 2 scheduler, tạo lịch `*/1 * * * *`, tắt 1 scheduler giữa chừng, kiểm DB không trùng execution (unique slot).
- [x] Dispatch subagent review toàn bộ dải commit theo `requesting-code-review` (AGENTS.md §3, Review Focus); xử lý Critical/Important.
- [x] Cập nhật checkbox `GOALS.md`.
- [x] Commit cuối `chore: verify scheduler phase 4C (G9)`.
