# Phase 4 — Bài 3: Scheduling (đã triển khai)

> Trạng thái thực tế (2026-12-15): **đã triển khai theo [ADR-009](../../docs/adr/009-scheduler.md) và
> [design](../../docs/plans/2026-12-15-scheduler-design.md).**
> Có API CRUD lịch (`schedule`), timezone tài khoản (`auth`), use-case tạo execution từ lịch (`execution`),
> process riêng `src/entrypoints/scheduler.ts`, trạng thái kết thúc `SKIPPED`, test unit + integration DB thật.

## 1. Khái niệm

- **Cron expression** mô tả thời điểm lặp lại (`0 8 * * *` = 08:00 mỗi ngày). Hệ thống chỉ nhận **5 trường**
  (phút giờ ngày tháng thứ); 6 trường (có giây) bị trả `400` vì scheduler quét mỗi 5 giây.
- **`next_run_at`** là thời điểm cụ thể kế tiếp, tính bằng `croner` theo IANA timezone của lịch và lưu DB.
  Scheduler chỉ so sánh `next_run_at <= now()`.
- **Idempotency theo slot:** `scheduled_at` là giờ hẹn gốc (slot), không phải giờ chạy thật. Partial unique index
  `uq_executions_schedule_slot (schedule_id, scheduled_at)` chốt tối đa một dòng cho mỗi lần hẹn, kể cả `SKIPPED`.
- **Misfire:** lần hẹn bị lỡ xử lý theo `misfire_policy` của lịch; ngưỡng cố định 5 phút toàn hệ thống.

## 2. Hiện trạng đã có

| Thành phần | Trạng thái | Ghi chú |
|---|---|---|
| Bảng `schedules` | ✅ | `cron_expr`, `timezone`, `misfire_policy` (`SKIP`/`RUN_ONCE`), `is_active`, `next_run_at`, `last_run_at`, `deleted_at` |
| `users.timezone` | ✅ | IANA name, mặc định `UTC`; `GET/PATCH /api/v1/me` |
| `idx_schedules_due (next_run_at) WHERE is_active` | ✅ | Query lịch đến hạn của scheduler |
| `executions.schedule_id`, `scheduled_at` | ✅ | Scheduler ghi slot gốc; `SKIPPED` ghi lý do vào `error_message` |
| Unique index slot | ✅ | `uq_executions_schedule_slot (schedule_id, scheduled_at) WHERE schedule_id IS NOT NULL` |
| Domain `SKIPPED` | ✅ | Trạng thái kết thúc, worker không nhặt, retry trả `409` |
| API lịch | ✅ | `POST/GET /workflows/:id/schedules`, `PATCH/DELETE /schedules/:id`; tối đa 10 lịch chưa xoá (advisory lock theo workflow) |
| Scheduler process | ✅ | `scheduler.ts`, poll 5s, `pg_try_advisory_xact_lock`, gộp `SKIPPED`, graceful shutdown |
| Xoá lịch | ✅ | Xoá mềm (`deleted_at` + `is_active=false`); lịch sử vẫn giữ `schedule_id` |

## 3. Trả lời 5 câu hỏi của roadmap

1. **Lịch chạy 8 giờ sáng được lưu thế nào?**
   Lưu trong bảng `schedules`: `cron_expr = '0 8 * * *'` + `timezone` (IANA name, chép từ `users.timezone` lúc tạo) +
   `misfire_policy` + `next_run_at` (UTC `TIMESTAMPTZ`) được tính sẵn. Scheduler quét `is_active AND next_run_at <= now()`,
   không parse lại toàn bộ cron mỗi vòng.
2. **Server restart thì lịch có còn không?**
   Có. Lịch nằm trong PostgreSQL, không nằm trong RAM. `next_run_at` cũ vẫn ở đó; vòng quét sau tính các slot trong
   `[next_run_at, now]`, xử lý misfire theo policy rồi dời `next_run_at` sang lần hẹn đầu tiên `> now`.
3. **Hai Scheduler cùng chạy thì sao?**
   Mỗi vòng mở transaction và gọi `pg_try_advisory_xact_lock(918273645)`; bản không lấy được khoá bỏ vòng.
   Khoá tự nhả khi transaction kết thúc. Nếu vẫn xảy ra crash/chạy đè, unique index `(schedule_id, scheduled_at)`
   đảm bảo mỗi slot đúng một dòng execution (`DUPLICATE_SLOT` được coi là đã xử lý).
4. **Nếu server tắt lúc đến giờ chạy thì xử lý thế nào?**
   So với slot cuối: trễ ≤ 5 phút chạy bình thường; trễ > 5 phút:
   - `SKIP`: bỏ toàn bộ lần lỡ, ghi **1** dòng `SKIPPED` gộp (nêu số lần + khoảng giờ) và không tạo `PENDING`.
     Với `SKIP`, nếu `next_run_at` đã trễ > 5 phút thì cả cửa sổ (kể cả slot mới nhất) bị bỏ (AC8).
   - Downtime dài vượt giới hạn 1000 slot: chỉ duyệt các slot gần `now` nhất, lý do ghi "hơn N lần".
   - `RUN_ONCE`: chạy bù **1** lần cho slot gần nhất, các slot trước gộp **1** dòng `SKIPPED`.
   Workflow đang tắt: bỏ lặng lẽ nhưng vẫn dời `next_run_at`; workflow bị xoá: tắt lịch.
   Nếu lần chạy bị chặn bởi `FORBID`, ghi một dòng `SKIPPED` với lý do `FORBID`.
5. **Timezone và Daylight Saving Time ảnh hưởng ra sao?**
   Cron tính theo IANA timezone bằng `croner` v11 theo quy ước Vixie cron:
   - Spring-forward (giờ không tồn tại): lịch giờ cố định chạy ở giờ hợp lệ đầu tiên sau khoảng nhảy
     (vd `30 2 * * *` ngày 14/3/2027 ở `America/New_York` chạy 03:00); lịch interval bỏ lần 02:xx.
   - Fall-back (giờ lặp): lịch giờ cố định chỉ chạy 1 lần; lịch interval (`*/5`) chạy cả hai lượt 01:xx.
   - `next_run_at` luôn tính từ cron theo thời điểm sau `now`, không cộng chu kỳ vào giờ chạy thật nên không bị trôi giờ.

## 4. Vận hành

- 3 process: API (`dev:api`/`start`), Worker (`dev:worker`/`start:worker`), Scheduler (`dev:scheduler`/`start:scheduler`).
- Scheduler log mỗi vòng: có lấy được khoá không, số lịch đến hạn, số execution / `SKIPPED` đã tạo.
- Graceful shutdown: nhận `SIGTERM`/`SIGINT` thì làm xong vòng quét hiện tại rồi ngắt DB và thoát.

## Ghi nhớ nhanh

- [x] `next_run_at` là thời điểm cụ thể; `scheduled_at` là slot gốc để chống trùng bằng unique index.
- [x] Mọi thời gian lưu UTC; cron tính theo IANA timezone; có scheduler lock khi chạy nhiều instance.
- [x] Hiện trạng: schema + index + API + scheduler process + `SKIPPED` + test DST/misfire/lock đều đã xong.

## Thuật ngữ

`Cron Expression` · `next_run_at` · `Recurring Job` · `Timezone` · `DST` · `Missed Schedule` · `Scheduler Lock` · `Slot` · `Idempotent Scheduling`
