# Phase 4 — Bài 3: Scheduling (thiết kế, CHƯA triển khai)

> Trạng thái thực tế: **mới có schema và index, chưa có scheduler process, chưa có API quản lý lịch.**
> `src/entrypoints/scheduler.ts` **không tồn tại**; `src/modules/schedule/` chỉ có `deactivateByWorkflow`.
> `docs/architecture.md` liệt kê `scheduler.ts` trong kiến trúc mục tiêu — không phải code hiện có.

## 1. Khái niệm

- **Cron expression** mô tả thời điểm lặp lại (`0 8 * * *` = 08:00 mỗi ngày). Lịch được lưu dưới dạng biểu thức + timezone, không phải danh sách thời điểm.
- **`next_run_at`** là thời điểm cụ thể kế tiếp, tính sẵn và lưu DB. Scheduler chỉ so sánh `next_run_at <= now()`, không parse lại toàn bộ cron mỗi vòng.
- **Idempotency theo slot:** mỗi lần đến hạn tương ứng một `scheduled_at` xác định. Nếu scheduler chạy hai lần cho cùng slot, phải tạo tối đa một execution.

## 2. Đã có trong schema (nhưng chưa dùng)

| Thành phần | Trạng thái | Ghi chú |
|---|---|---|
| Bảng `schedules` | ✅ | `cron_expr`, `timezone` (mặc định `UTC`), `is_active`, `next_run_at NOT NULL`, `last_run_at` |
| `idx_schedules_due (next_run_at) WHERE is_active` | ✅ | Đúng query "lịch đang bật đến hạn" |
| `executions.schedule_id`, `scheduled_at` | ✅ | Cột đã có, luôn `NULL` vì chưa có scheduler |
| `uq_executions_schedule_slot (schedule_id, scheduled_at)` | ✅ | Partial unique index chống trùng slot |
| Scheduler process | ❌ | Không có `src/entrypoints/scheduler.ts` |
| API CRUD schedule | ❌ | `docs/api/features.md` không có endpoint schedule |
| Module schedule đầy đủ | ❌ | Chỉ có `deactivateByWorkflow` (gọi khi workflow bị xóa mềm) |

## 3. Thiết kế dự kiến cho scheduler

1. **Chọn instance chạy:** đơn giản nhất là đúng **một** process scheduler. Nếu chạy nhiều bản, phải có **scheduler lock** — `pg_advisory_lock` hoặc một dòng lock trong DB — để chỉ một bản quét.
2. **Claim lịch đến hạn:**
   ```sql
   SELECT id, workflow_id, cron_expr, timezone, next_run_at
   FROM schedules
   WHERE is_active AND next_run_at <= NOW()
   ORDER BY next_run_at ASC
   LIMIT 100
   FOR UPDATE SKIP LOCKED;
   ```
3. **Tạo execution:** chụp snapshot workflow, `INSERT` với `trigger_type='schedule'`, `schedule_id`, `scheduled_at = next_run_at` (slot, không phải `now()`), `status='PENDING'`.
4. **Chống trùng:** partial unique index `(schedule_id, scheduled_at)` là chốt cuối. Insert vi phạm → bỏ qua slot đó thay vì tạo execution thứ hai.
5. **Tiến lịch:** sau khi xử lý slot, tính `next_run_at` kế tiếp **lớn hơn now** và `last_run_at`; cập nhật trong cùng transaction với insert nếu có thể.
6. **Workflow không hoạt động/đã xóa:** bỏ qua và tắt lịch (`is_active=false`), không tạo execution.

## 4. Timezone và DST

- DB lưu `TIMESTAMPTZ` (UTC); `timezone` là IANA name (`Asia/Ho_Chi_Minh`), không phải offset `+07:00` — offset sẽ sai khi DST đổi.
- Cron phải được tính **trong timezone của lịch**, rồi quy về UTC để lưu.
- **DST spring-forward:** giờ không tồn tại (vd 02:30 bị nhảy lên 03:30). Cần chính sách: bỏ slot, hay chạy ngay sau khi chuyển giờ.
- **DST fall-back:** giờ lặp hai lần (02:30 xuất hiện hai lần). Cần chính sách: chạy một lần hay hai lần.
- Việt Nam không có DST, nhưng code dùng cron library nên vẫn phải kiểm thử bằng timezone có DST (`America/New_York`).

## 5. Missed schedule (server tắt lúc đến giờ)

- Khi restart, `next_run_at` đã ở quá khứ. Hai lựa chọn:
  - **Skip:** chạy slot gần nhất rồi tiến tới tương lai; bỏ các slot đã lỡ. Phù hợp báo cáo định kỳ.
  - **Catch-up:** chạy bù từng slot đã lỡ (có giới hạn N) rồi tiến tới tương lai. Phù hợp job cần đủ dữ liệu.
- Chính sách nên là **cấu hình của schedule**, mặc định `skip` để tránh bão execution sau downtime dài.
- Dù chọn gì, `scheduled_at` phải là slot gốc để unique index và lịch sử phản ánh đúng.

## 6. Việc tiếp theo (thứ tự đề xuất)

1. API schedule: `POST/GET/PUT/DELETE /workflows/:id/schedules` (ownership như các endpoint khác), validate cron + timezone bằng Zod.
2. Service tính `next_run_at` (dùng cron library, có test DST).
3. Entrypoint `scheduler.ts` + scheduler lock + claim `SKIP LOCKED`.
4. Tạo execution từ slot, dựa vào unique index để idempotent.
5. Integration test: hai scheduler chạy song song → đúng một execution/slot; restart → không mất lịch; workflow bị xóa → lịch tắt.

## 7. Câu hỏi mở

- Có cần chạy bù (catch-up) không, hay chỉ skip?
- Scheduler nên là process riêng hay chạy chung API? (Riêng dễ scale/restart độc lập nhưng thêm container.)
- Khi scheduler tạo execution nhưng workflow đang có execution `FORBID` hoạt động: bỏ slot hay đánh dấu `SKIPPED`?

## Ghi nhớ nhanh

- [ ] `next_run_at` là thời điểm cụ thể; `scheduled_at` là slot gốc để chống trùng bằng unique index.
- [ ] Mọi thời gian lưu UTC; cron tính theo IANA timezone; phải có scheduler lock nếu chạy nhiều instance.
- [ ] Hiện trạng: schema + index ✅, scheduler process/API ❌.

## Thuật ngữ

`Cron Expression` · `next_run_at` · `Recurring Job` · `Timezone` · `DST` · `Missed Schedule` · `Scheduler Lock` · `Slot` · `Idempotent Scheduling`
