# GOALS — Phase 4 · C: Scheduler (cron)

> Làm theo [design](./docs/plans/2026-12-15-scheduler-design.md) và [ADR-009](./docs/adr/009-scheduler.md).
> `AC n` = acceptance criteria số n ở mục 7 của design. Mỗi mục làm theo TDD (test fail → code → pass) rồi commit trên `main`.
> Làm theo thứ tự: mục sau dùng kết quả của mục trước.

## G0. Chốt trước khi code

- [ ] `misfirePolicy` bắt buộc khi tạo lịch? Nếu không: mặc định `SKIP` hay `RUN_ONCE`?
- [ ] Cron cho phép trường giây (6 trường) hay chỉ 5 trường?
- [ ] Có giới hạn số lịch mỗi workflow không?
- [ ] Ghi câu trả lời vào mục 8 của design; ADR-009 chuyển `Accepted`.
- [ ] Viết implementation plan `docs/plans/2026-12-15-scheduler-plan.md` (skill `writing-plans`).

## G1. Schema

- [ ] Một migration: `users.timezone` (mặc định `UTC`); `schedules.misfire_policy` + CHECK, `schedules.deleted_at`;
      CHECK `executions.status` thêm `SKIPPED`.
- [ ] `docs/database/schema.md`, `erd.md` cập nhật theo.

**Xong khi:** `npm run db:migrate` chạy sạch trên DB mới và DB đang có dữ liệu.

## G2. `SKIPPED` trong domain execution

- [ ] `SKIPPED` là trạng thái kết thúc trong `execution/domain/`, mapper đọc được.
- [ ] Worker không nhặt; retry `SKIPPED` → 409.

**Xong khi:** AC 13 pass.

## G3. Tính lịch bằng croner

- [ ] Cài `croner` (v11+). Hàm tính `next_run_at` sau một thời điểm, và liệt kê các lần hẹn trong một khoảng (có giới hạn).
- [ ] Test DST với `America/New_York` và `Asia/Ho_Chi_Minh`.

**Xong khi:** AC 1–4 pass.

## G4. Timezone tài khoản (module `auth`)

- [ ] `GET /api/v1/me`, `PATCH /api/v1/me` (kiểm tra IANA name).
- [ ] `getUserTimezone(userId)` export qua `auth/index.ts`.

**Xong khi:** phần timezone của AC 16 pass.

## G5. API quản lý lịch (module `schedule`)

- [ ] `POST`/`GET /workflows/:id/schedules`, `PATCH`/`DELETE /schedules/:id`.
- [ ] Chép timezone tài khoản lúc tạo; đổi cron hoặc bật lại → tính lại `next_run_at` từ hiện tại; xoá mềm.

**Xong khi:** AC 14, 15, 16 pass.

## G6. Tạo execution từ lịch (module `execution`)

- [ ] Use-case nhận `scheduleId`, `scheduledAt`; trả kết quả `CREATED` / `FORBIDDEN_BY_POLICY` / `DUPLICATE_SLOT` / `WORKFLOW_INACTIVE`.
- [ ] Use-case ghi dòng `SKIPPED` kèm lý do.

**Xong khi:** test use-case cho cả 4 kết quả pass; không có import chéo module.

## G7. Process scheduler

- [ ] `src/entrypoints/scheduler.ts`: poll 5 giây, `pg_try_advisory_xact_lock`, ngưỡng misfire 5 phút,
      gộp `SKIPPED`, dời `next_run_at`, workflow tắt thì bỏ lặng lẽ, workflow mất thì tắt lịch.
- [ ] Graceful shutdown: SIGTERM → làm xong vòng hiện tại rồi thoát.
- [ ] npm script `dev:scheduler`, `start:scheduler`.

**Xong khi:** AC 5–12 pass (integration, DB thật).

## G8. Web & tài liệu

- [ ] Web: badge `SKIPPED` và hiển thị lý do trong chi tiết execution.
- [ ] `docs/api/openapi.yaml`, `features.md`, `examples.md`, `error-convention.md` (nếu có mã lỗi mới).
- [ ] README: cách chạy 3 process; bảng tiến độ Phase 4.
- [ ] `notes/phase-4/03-scheduling.md`: cập nhật hiện trạng và câu trả lời 5 câu hỏi của roadmap.

## G9. Kiểm chứng & review

- [ ] `npm run build`, `npm run lint`, `npm run debt:check`, `npm run techdebt:check`, `npm test`, `npm run test:web` đều pass.
- [ ] Chạy thử thủ công: API + worker + 2 scheduler; tạo lịch `*/1 * * * *`; tắt 1 scheduler giữa chừng → không trùng execution.
- [ ] Code review (skill `requesting-code-review`).
