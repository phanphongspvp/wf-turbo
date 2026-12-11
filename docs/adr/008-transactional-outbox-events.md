# ADR-008: Transactional outbox cho event xuyên tiến trình

- **Trạng thái:** Proposed (chờ developer duyệt)
- **Ngày:** 2026-12-11
- **Liên quan:** [001-modular-monolith.md](./001-modular-monolith.md), [002-database-choice.md](./002-database-choice.md), [003-job-lifecycle.md](./003-job-lifecycle.md)

---

## 1. Context

V1 dùng `EventBus` in-process (`EventEmitter`). Các emit hiện tại:

| Nơi phát | Vấn đề |
|---|---|
| `workflow.deleted` (API, sau commit) | API crash sau commit trước emit → execution đang chạy không bị hủy; event không tồn tại ở process Worker |
| `execution.succeeded/failed` (Worker) | Worker không có listener; process API không nghe được → event mất |
| `execution.failed` khi reaper (Worker) | Cùng vấn đề xuyên process |

Hệ quả: hành vi phụ thuộc event không đảm bảo; nếu sau này thêm Notification/Scheduler
tiêu thụ event, sẽ mất sự kiện hoặc xử lý không nhất quán.

## 2. Options Considered

| Phương án | Đánh giá |
|---|---|
| A. Giữ in-process, chấp nhận | Không đảm bảo; sai khi tách process |
| B. Gọi trực tiếp module khác trong cùng transaction | Vi phạm ADR-001 (query bảng chéo module); tạo phụ thuộc vòng |
| **C. Transactional outbox + dispatcher (Chọn)** | Ghi event cùng transaction với thay đổi; ít nhất một lần; một PostgreSQL |
| D. Redis/BullMQ | Thêm hạ tầng + dual-write (ADR-002 Revisit) |

## 3. Decision (đề xuất)

1. Thêm bảng `event_outbox` (`id BIGSERIAL`, `topic`, `payload JSONB`, `attempts`,
   `created_at`, `processed_at`, `locked_at`).
2. Module phát event ghi outbox **trong cùng transaction** với thay đổi trạng thái:
   - `workflow.softDelete` → `workflow.deleted` (cùng transaction với UPDATE workflows).
3. Dispatcher chạy định kỳ (API và/hoặc Worker), claim row bằng `FOR UPDATE SKIP LOCKED`,
   publish qua `EventBus`, rồi đánh `processed_at`. Lỗi → tăng `attempts`, để retry;
   quá ngưỡng → log ERROR (DLQ đơn giản bằng `processed_at IS NULL AND attempts >= N`).
4. Publish là **at-least-once**; handler phải idempotent (hủy execution/đánh dấu đã xử lý
   theo `executionId`).
5. Bỏ các emit chỉ có ý nghĩa trong cùng process nếu không có consumer thật; event cần
   xuyên process phải đi qua outbox.
6. Trong lúc chuyển đổi, giữ `EventBus` làm transport của dispatcher; sau này thay bằng
   broker thật mà không đổi nơi phát.

## 4. Consequences

### Tích cực
- Không mất event khi crash giữa commit và publish.
- Event đến được process khác (API ↔ Worker) qua DB.
- Giữ được ranh giới module (ADR-001): phát event thay vì gọi chéo bảng.

### Tiêu cực & Biện pháp kiểm soát
- **At-least-once:** handler có thể chạy 2 lần. *Kiểm soát:* thao tác idempotent
  (`CANCELLED` chỉ khi còn `PENDING/RUNNING`; đã có status guard).
- **Tải DB tăng:** mỗi event thêm 1 insert + dispatcher poll. *Kiểm soát:* poll 1 giây,
  index `(processed_at, id)`, dọn row đã xử lý theo retention.
- **Độ trễ:** phụ thuộc chu kỳ dispatcher (≤1 giây). Chấp nhận ở V1.
- **Thứ tự:** không đảm bảo theo topic nếu nhiều dispatcher; dùng `id` tăng dần và một
  dispatcher/partition nếu cần thứ tự.

## 5. Revisit Trigger

1. Cần đảm bảo thứ tự hoặc exactly-once → broker có partition/transaction.
2. Khối lượng event lớn → chuyển sang Redis/BullMQ (ADR-002 Revisit).
3. Cần nhiều consumer độc lập → mô hình pub/sub thay vì một dispatcher.
