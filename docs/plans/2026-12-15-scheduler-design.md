# Scheduler (cron) — Design

**Ngày:** 2026-12-15
**Trạng thái:** Đã duyệt (2026-12-15)
**Liên quan:** [ADR-009](../adr/009-scheduler.md), ADR-001/002/003/004, `notes/phase-4/03-scheduling.md`, roadmap Phase 4 · C

## 1. Mục đích & lý do

Hiện workflow chỉ chạy khi người dùng bấm (`trigger_type = manual`). Bài này cho workflow **tự chạy
theo lịch cron** và trả lời 5 câu hỏi của roadmap: lưu lịch thế nào, restart có mất lịch không,
hai scheduler cùng chạy thì sao, server tắt đúng giờ hẹn thì sao, timezone/DST ảnh hưởng ra sao.

Scheduler chỉ thay người bấm nút: nó tạo execution `PENDING`; worker hiện có chạy như cũ.

## 2. Goals

1. API quản lý lịch cho workflow (tạo / xem / sửa / xoá mềm), có kiểm tra quyền sở hữu.
2. Người dùng đặt timezone cho tài khoản; lịch chép timezone đó lúc tạo.
3. Tính `next_run_at` theo cron + IANA timezone, đúng cả ngày đổi giờ DST.
4. Process `scheduler.ts` quét lịch đến hạn, tạo execution `trigger_type = schedule`.
5. Hai bản scheduler cùng chạy → mỗi lần hẹn đúng một dòng execution.
6. Lần hẹn bị lỡ xử lý theo `misfire_policy` của lịch, có dấu vết `SKIPPED`.
7. `FORBID` khi lần trước còn chạy → bỏ lần hẹn, ghi `SKIPPED`.

## 3. Non-goals

- Chạy bù tất cả các lần lỡ, và biến thời gian `${scheduledAt}` trong workflow.
- Ngưỡng misfire cấu hình theo từng lịch (cố định 5 phút).
- Chia việc giữa nhiều bản scheduler (khoá từng dòng).
- Lịch "đi theo người" khi đổi timezone tài khoản (lịch cũ giữ timezone lúc tạo).
- Sửa timezone của một lịch đã tạo (muốn đổi thì xoá và tạo lại).
- Giao diện quản lý lịch trên web (chỉ hiển thị trạng thái `SKIPPED` trong lịch sử).
- Thông báo cho người dùng khi bị lỡ lịch (module notification).
- Redis/BullMQ (ADR-002).

## 4. Ràng buộc

- ADR-001: `scheduler.ts` là composition root, gọi module qua `index.ts`. `schedule` không đọc bảng
  `users`; lấy timezone qua `auth/index.ts`. Không truyền transaction xuyên module.
- ADR-002: chỉ PostgreSQL. Schema đổi qua Prisma Migrate.
- `execution/domain/` thuần TypeScript; luật về `SKIPPED` nằm trong domain.
- Lỗi API theo `{ error: { code, message, details?, requestId } }`; tài nguyên của người khác → 404.
- Không `ON DELETE CASCADE` vào lịch sử; lịch xoá mềm.

## 5. Các quyết định đã chốt (tóm tắt hội thoại)

| # | Câu hỏi | Quyết định | Lý do của developer |
|---|---|---|---|
| 1 | Vòng quét chạy ở đâu | Process riêng | Chạy nhiều worker; không muốn N scheduler |
| 2 | Lần hẹn bị lỡ | Theo từng lịch: `SKIP` / `RUN_ONCE` | Nhắc họp thì bỏ; báo cáo thì chạy bù 1 lần; health-check thì bỏ |
| 3 | Chạy bù tất cả | Không làm | Workflow không biết mình chạy cho ngày nào → kết quả giống hệt nhau |
| 4 | Ngưỡng coi là lỡ | 5 phút, cố định toàn hệ thống | Đủ cho nhắc họp; bớt một khái niệm cho người dùng |
| 5 | `scheduled_at` ghi giờ nào | Giờ hẹn (slot) | Chống chạy 2 lần qua unique index khi crash/chạy 2 bản |
| 6 | Timezone lấy từ đâu | Tài khoản, chép vào lịch lúc tạo | Lịch "gắn với một nơi"; đơn giản, dùng cột có sẵn |
| 7 | DST | Theo croner (Vixie cron) | Giờ cố định: nhảy → chạy 03:00, lặp → 1 lần; lặp theo khoảng: giữ nhịp thời gian thật |
| 8 | Hai scheduler cùng chạy | Khoá theo vòng quét (`pg_try_advisory_xact_lock`) + unique index | Vài chục lịch; DB đảm bảo đúng, process có dự phòng, thay phiên nhau |
| 9 | `FORBID` khi lần trước còn chạy | Bỏ lần hẹn, ghi `SKIPPED` | Người dùng thấy lý do thiếu lần chạy |
| 10 | Misfire có dấu vết không | Có, `SKIPPED` | Bằng chứng duy nhất cho thấy hệ thống từng sập |
| 11 | Workflow đang tắt | Bỏ lặng lẽ, vẫn dời `next_run_at` | Người dùng tự tắt, đã biết |
| 12 | Lỡ nhiều lần | Gộp thành 1 dòng `SKIPPED` | Tránh bão dòng và rác lịch sử |
| 13 | `RUN_ONCE` lỡ nhiều lần | 1 execution chạy bù + 1 dòng `SKIPPED` gộp các lần trước | Người dùng thấy ngay trong danh sách |
| 14 | Xoá lịch | Xoá mềm | Lịch sử luôn truy được lịch gốc |
| 15 | Thư viện cron | `croner` v11+ | Tài liệu ghi rõ hành vi DST; không kéo dependency |

## 6. Thiết kế

### 6.1. Schema (một migration)

| Bảng | Thay đổi |
|---|---|
| `users` | Thêm `timezone VARCHAR(64) NOT NULL DEFAULT 'UTC'` |
| `schedules` | Thêm `misfire_policy VARCHAR(10) NOT NULL` + CHECK `IN ('SKIP','RUN_ONCE')`; thêm `deleted_at TIMESTAMPTZ` |
| `executions` | Mở rộng CHECK `status` thêm `'SKIPPED'` |

Index `idx_schedules_due (next_run_at) WHERE is_active` giữ nguyên: xoá mềm đặt luôn `is_active = false`.

### 6.2. API

| Method | Path | Module | Ghi chú |
|---|---|---|---|
| `GET` | `/api/v1/me` | auth | Trả `id`, `email`, `timezone` |
| `PATCH` | `/api/v1/me` | auth | Sửa `timezone`; kiểm tra IANA name hợp lệ → sai thì 400 |
| `POST` | `/api/v1/workflows/:id/schedules` | schedule | Body `cronExpr`, `misfirePolicy`; timezone lấy từ tài khoản; trả 201 kèm `nextRunAt` |
| `GET` | `/api/v1/workflows/:id/schedules` | schedule | Không trả lịch đã xoá |
| `PATCH` | `/api/v1/schedules/:id` | schedule | Sửa `cronExpr` / `misfirePolicy` / `isActive`; đổi cron hoặc bật lại → tính lại `next_run_at` từ hiện tại |
| `DELETE` | `/api/v1/schedules/:id` | schedule | Xoá mềm; 204 |

Lịch của workflow người khác hoặc đã xoá → 404. Cron sai cú pháp → 400 `VALIDATION_ERROR`.

### 6.3. Vòng quét (mỗi 5 giây)

```
mở transaction T
  pg_try_advisory_xact_lock(SCHEDULER_LOCK_KEY) = false → kết thúc T, chờ vòng sau
  due = lịch is_active AND next_run_at <= now() (giới hạn số dòng mỗi vòng)
  với mỗi lịch:
    slots  = các lần hẹn theo cron trong [next_run_at, now]
    latest = slot cuối; older = các slot trước latest
    tre    = now - latest

    nếu workflow đang tắt          → không ghi gì
    ngược lại:
      if SKIP và (tre > 5 phút hoặc now - next_run_at > 5 phút)
                                     → toàn bộ slots gộp 1 SKIPPED tại latest
      ngược lại nếu RUN_ONCE trễ > 5 phút → chạy latest; older (nếu có) gộp 1 SKIPPED
      ngược lại (trễ ≤ 5 phút)     → chạy latest; older (nếu có) gộp 1 SKIPPED

      "chạy" một slot:
        tạo execution PENDING (trigger=schedule, schedule_id, scheduled_at=slot)
        bị chặn bởi FORBID → ghi SKIPPED tại slot đó, lý do FORBID
        trùng (schedule_id, scheduled_at) → coi như đã xử lý

    dời next_run_at = lần hẹn đầu tiên > now; last_run_at = now
kết thúc T → khoá tự nhả
```

- Dòng `SKIPPED` gộp mang `scheduled_at` = slot cuối của nhóm; `error_message` ghi số lần lỡ và khoảng
  thời gian, ví dụ *"Bỏ qua 36 lần hẹn (07:00–09:55 15/12) do scheduler không hoạt động"*.
- Lưu ý AC8: với `SKIP`, nếu cả cửa sổ đã quá hạn > 5 phút kể từ `next_run_at` thì bỏ toàn bộ slot (kể cả
  slot vừa mới đến), ghi 1 dòng `SKIPPED` tại slot cuối.
- Workflow đã bị xoá (không tìm thấy) → tắt lịch (`is_active = false`), không ghi execution.
- Khi downtime dài vượt giới hạn duyệt slot, giữ **các slot gần `now` nhất** (không giữ slot đầu) để slot
  chạy bù/cuối kỳ luôn đúng; lý do ghi "hơn N lần".

### 6.4. Ranh giới module

| Module | Việc mới |
|---|---|
| `auth` | Cột `timezone`, `GET/PATCH /me`, hàm `getUserTimezone(userId)` export qua `index.ts` |
| `schedule` | CRUD lịch, tính `next_run_at`/`slots` bằng croner, `findDue`, `advance`, `deactivate` |
| `execution` | Use-case tạo execution từ lịch (nhận `scheduleId`, `scheduledAt`), ghi `SKIPPED`, trả kết quả `CREATED` / `FORBIDDEN_BY_POLICY` / `DUPLICATE_SLOT` / `WORKFLOW_INACTIVE` thay vì ném lỗi HTTP; `SKIPPED` trong domain là trạng thái kết thúc |
| `entrypoints/scheduler.ts` | Vòng lặp, khoá, ghép `schedule` + `execution`; graceful shutdown: nhận SIGTERM thì làm xong vòng hiện tại rồi thoát |

### 6.5. Vận hành

- npm script `dev:scheduler`, `start:scheduler`; README hướng dẫn chạy 3 process.
- Log mỗi vòng: có lấy được khoá không, số lịch đến hạn, số execution / `SKIPPED` đã tạo.
- Web: badge cho trạng thái `SKIPPED` và hiển thị lý do trong chi tiết execution.

## 7. Acceptance criteria

**Tính `next_run_at` (unit test, croner, `America/New_York`):**
1. `30 2 * * *` ngày 14/3/2027 → chạy 03:00 cùng ngày.
2. `30 1 * * *` ngày 7/11/2027 → chỉ 1 lần.
3. `*/5 * * * *` ngày 7/11/2027 → chạy cả hai lượt 01:00–01:55; ngày 14/3/2027 → không có lần nào 02:xx.
4. `0 8 * * *` với `Asia/Ho_Chi_Minh` → 01:00 UTC; lần sau tính từ cron, không trôi theo giờ chạy thật.

**Scheduler (integration test, DB thật):**
5. Lịch đến hạn → 1 execution `PENDING`, `trigger_type=schedule`, `scheduled_at` = slot; `next_run_at` > now.
6. Hai vòng quét chạy song song → đúng 1 execution cho slot.
7. Đã có execution cho slot nhưng `next_run_at` chưa dời (mô phỏng crash) → vòng quét không tạo thêm, chỉ dời lịch.
8. `SKIP`, `next_run_at` trễ 3 giờ, cron `*/5` → 1 dòng `SKIPPED` (lý do ghi 36 lần), 0 `PENDING`.
9. `RUN_ONCE`, lỡ 3 lần hẹn hằng ngày → 1 `PENDING` tại slot gần nhất + 1 `SKIPPED` gộp 2 lần trước.
10. Trễ ≤ 5 phút → chạy bình thường, không có `SKIPPED`.
11. `FORBID` và đang có execution `RUNNING` → 1 dòng `SKIPPED` lý do FORBID.
12. Workflow đang tắt → không có dòng nào; `next_run_at` đã dời. Bật lại → không bị coi là misfire.
13. Worker không nhặt `SKIPPED`; retry `SKIPPED` → 409.

**API:**
14. CRUD lịch đúng quyền sở hữu; lịch người khác / đã xoá → 404; cron sai hoặc 6 trường → 400;
    không gửi `misfirePolicy` → lưu `RUN_ONCE`; lịch thứ 11 (kể cả hai request song song) → 422.
15. Xoá mềm → scheduler bỏ qua; execution cũ vẫn giữ `schedule_id`.
16. `PATCH /me` timezone sai → 400; lịch tạo sau chép timezone mới; lịch cũ giữ timezone cũ.

**Chung:** `npm run build`, `npm run lint`, `npm run debt:check`, `npm run techdebt:check`, `npm test` đều pass.

## 8. Câu hỏi đã chốt khi duyệt (2026-12-15)

| # | Câu hỏi | Quyết định | Lý do |
|---|---|---|---|
| 1 | `misfirePolicy` khi tạo lịch | Không bắt buộc, mặc định `RUN_ONCE` | Chạy bù sai thì thấy ngay; bỏ sót thì mất dữ liệu âm thầm |
| 2 | Cron có trường giây | Chỉ 5 trường (nhanh nhất mỗi phút); 6 trường → 400 | Scheduler quét 5 giây, không đạt độ chính xác tới giây; chặn gõ nhầm gây tải gấp 60 lần |
| 3 | Số lịch mỗi workflow | Tối đa 10 lịch chưa xoá; vượt → 422 | Đủ cho nhiều khung giờ/policy; chặn tạo nhầm hàng loạt (tiền lệ: tối đa 100 bước) |

Lưu ý cho người implement (giới hạn 10 lịch): "đếm rồi insert" có race — hai request song song cùng thấy 9
lịch và cùng insert thành 11. Phải tuần tự hoá việc tạo lịch theo từng workflow (vd: khoá dòng workflow hoặc
advisory lock theo `workflow_id` trong transaction) và có test hai request song song.

## 9. Để lại cho người implement

- Số dòng tối đa mỗi vòng quét, giới hạn số lần duyệt khi đếm slot, timeout của transaction khoá.
- Hằng số khoá advisory (một số `bigint` cố định, ghi chú trong code).
- Cách croner nhận cron 5 trường và bật chế độ DST theo Vixie cron (kiểm bằng test ở mục 7).
