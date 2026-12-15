# ADR-009: Scheduler — process riêng, khoá theo vòng quét, xử lý lần hẹn bị lỡ

- **Trạng thái:** Proposed (chờ developer duyệt)
- **Ngày:** 2026-12-15
- **Liên quan:** [001-modular-monolith.md](./001-modular-monolith.md), [002-database-choice.md](./002-database-choice.md), [003-job-lifecycle.md](./003-job-lifecycle.md), [004-worker-graceful-shutdown.md](./004-worker-graceful-shutdown.md)
- **Design chi tiết:** [docs/plans/2026-12-15-scheduler-design.md](../plans/2026-12-15-scheduler-design.md)

---

## 1. Context

Phase 4 yêu cầu workflow chạy tự động theo lịch, và "server restart không làm mất các lịch đã lưu".
Hiện trạng: bảng `schedules`, `executions.schedule_id/scheduled_at` và unique index
`uq_executions_schedule_slot (schedule_id, scheduled_at)` đã có, nhưng chưa có process tạo execution
theo lịch, chưa có API quản lý lịch, chưa có hàm tính `next_run_at`.

Các vấn đề cần quyết định:
1. Vòng quét lịch chạy ở process nào.
2. Ngăn hai bản scheduler cùng chạy (deploy chồng, chạy nhầm) tạo trùng execution.
3. Lần hẹn bị lỡ (scheduler tắt đúng giờ hẹn) xử lý thế nào.
4. Lần hẹn đến giờ khi lần trước vẫn đang chạy và workflow để `FORBID`.
5. Timezone và DST.

## 2. Options Considered

### 2.1. Nơi chạy vòng quét

| Phương án | Đánh giá |
|---|---|
| **A. Process riêng `scheduler.ts` (Chọn)** | Tách trách nhiệm; scale worker không kéo theo nhiều scheduler |
| B. Chạy ké trong worker | N worker = N scheduler cùng quét |
| C. Chạy ké trong API | API scale ngang cũng gặp như B; đổi vòng đời API |

### 2.2. Chống hai scheduler cùng tạo execution

| Phương án | Đánh giá |
|---|---|
| ① Leader lock theo phiên (`pg_advisory_lock`) | Cần kết nối riêng ngoài pool Prisma; pool đóng kết nối thì khoá tự nhả mà process không biết |
| ② Khoá từng dòng `FOR UPDATE SKIP LOCKED` | Chia việc được, nhưng phải giữ khoá dòng qua cả hai bước ghi ở hai module → transaction xuyên module |
| ③ Unique index `(schedule_id, scheduled_at)` | Đã có; chốt chặn tính đúng, nhưng các bản vẫn làm việc thừa |
| **① biến thể theo transaction + ③ (Chọn)** | Mỗi vòng `pg_try_advisory_xact_lock`; không cần kết nối riêng; ③ đảm bảo tính đúng khi crash giữa chừng |

### 2.3. Lần hẹn bị lỡ (misfire)

| Phương án | Đánh giá |
|---|---|
| Chỉ bỏ qua | Mất lần chạy âm thầm khi restart đúng giờ |
| Chạy bù tất cả | Workflow chưa biết mình chạy cho lần hẹn nào → các lần chạy bù cho kết quả giống hệt nhau; gây bão execution |
| **Policy theo từng lịch: `SKIP` / `RUN_ONCE` (Chọn)** | Mỗi lịch chọn theo mục đích; chạy bù tất cả để sau khi workflow có biến thời gian |

## 3. Decision (đề xuất)

1. **Process riêng** `src/entrypoints/scheduler.ts`, poll mỗi 5 giây; tạo execution `PENDING`,
   worker hiện có chạy như execution manual.
2. **Khoá theo vòng quét:** mỗi vòng mở một transaction, gọi `pg_try_advisory_xact_lock(<hằng số>)`.
   Không lấy được → bỏ vòng. Lấy được → quét và xử lý xong rồi mới kết thúc transaction.
   Transaction chỉ giữ khoá; các thao tác ghi đi qua `index.ts` của module `execution` / `schedule`
   như bình thường (không truyền transaction xuyên module).
3. **Idempotent theo lần hẹn:** mọi dòng execution do scheduler tạo (kể cả `SKIPPED`) có
   `scheduled_at` = thời điểm hẹn theo cron, không phải thời điểm chạy thật.
   Vi phạm `uq_executions_schedule_slot` = "lần hẹn này đã xử lý" → bỏ qua và tiếp tục dời lịch.
4. **`next_run_at`** luôn tính từ cron cho lần hẹn **sau thời điểm hiện tại**, không tính "lần chạy + chu kỳ".
5. **Misfire:** ngưỡng cố định 5 phút cho toàn hệ thống. Cột mới `schedules.misfire_policy`:
   - Trễ ≤ 5 phút: chạy bình thường.
   - `SKIP`: không chạy; ghi **1** dòng `SKIPPED` gộp tất cả lần hẹn bị lỡ.
   - `RUN_ONCE`: chạy 1 lần cho lần hẹn gần nhất; các lần lỡ trước đó gộp thành **1** dòng `SKIPPED`.
6. **Trạng thái execution mới `SKIPPED`** (kết thúc, không retry, worker không nhặt). Lý do ghi vào
   `error_message`. Dùng cho: misfire, và `FORBID` khi lần trước còn chạy (bỏ lần hẹn đó).
7. **Workflow đang tắt:** bỏ qua lặng lẽ (không ghi dòng nào) nhưng vẫn dời `next_run_at`,
   để khi bật lại không bị coi là misfire.
8. **Timezone:** lưu IANA name. `users.timezone` (mặc định `UTC`) được **chép** vào
   `schedules.timezone` lúc tạo lịch; đổi timezone tài khoản không ảnh hưởng lịch cũ.
9. **DST:** dùng thư viện `croner` (v11+), theo quy ước Vixie cron:
   lịch giờ cố định — giờ không tồn tại chạy ở giờ hợp lệ đầu tiên sau khoảng nhảy, giờ lặp chạy 1 lần;
   lịch lặp theo khoảng — giờ không tồn tại bỏ, giờ lặp chạy cả hai lượt.
10. **Xoá lịch là xoá mềm** (`schedules.deleted_at`, đồng thời `is_active = false`) để lịch sử
    execution luôn truy được lịch gốc.

## 4. Consequences

### Tích cực
- Lịch nằm trong DB: restart không mất lịch; lần hẹn lỡ được xử lý theo policy, có dấu vết.
- Mỗi lần hẹn có đúng một dòng trong lịch sử (chạy hoặc `SKIPPED`), kể cả khi crash hay chạy 2 bản.
- Không thêm hạ tầng (đúng ADR-002), không có transaction xuyên module (đúng ADR-001).

### Tiêu cực & Biện pháp kiểm soát
- **Thêm một process phải vận hành.** *Kiểm soát:* npm script, graceful shutdown như worker (ADR-004).
- **Không chia việc giữa các bản scheduler.** Chấp nhận: dự kiến vài chục lịch.
- **Transaction giữ một kết nối suốt vòng quét.** *Kiểm soát:* giới hạn số lịch mỗi vòng; đặt timeout
  transaction lớn hơn mặc định 5 giây của Prisma.
- **Thêm trạng thái `SKIPPED`.** *Kiểm soát:* migration mở rộng CHECK, cập nhật domain, mapper, OpenAPI, web.
- **`error_message` mang lý do bỏ qua, không phải lỗi.** Chấp nhận ở V1; tách cột nếu cần.

## 5. Revisit khi

- Số lịch đủ lớn để một bản scheduler không quét kịp trong một chu kỳ → xét khoá từng dòng (②).
- Workflow có biến thời gian (`${scheduledAt}`) → xét thêm policy chạy bù tất cả.
- Chuyển sang Redis/BullMQ (ADR-002 Revisit) → xét repeatable job thay process riêng.
