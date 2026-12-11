# ADR-007: Retry policy và ý nghĩa `attempts` / `max_attempts`

- **Trạng thái:** Proposed (chờ developer duyệt)
- **Ngày:** 2026-12-11
- **Liên quan:** [003-job-lifecycle.md](./003-job-lifecycle.md), [004-worker-graceful-shutdown.md](./004-worker-graceful-shutdown.md)

---

## 1. Context

- `executions.attempts` hiện tăng mỗi lần job được claim, kể cả khi worker **release** do
  shutdown (ADR-004) — nên deploy liên tục có thể tăng `attempts` vô hạn.
- `max_attempts` (mặc định 3) và `next_retry_at` có trong schema nhưng không được đọc/ghi.
- Bước lỗi hoặc worker chết đánh `FAILED`; user phải retry thủ công.
- ADR-004 §5 và ADR-003 §5 đã ghi nhận: cần tách **số lượt chạy** khỏi **số lần lỗi** và
  phân loại lỗi trước khi retry tự động.

## 2. Options Considered

| Phương án | Đánh giá |
|---|---|
| A. Giữ retry thủ công | Đơn giản nhưng user phải theo dõi; lỗi tạm thời (mạng, 5xx) không tự phục hồi |
| B. Retry vô hạn với backoff | Có thể lặp hiệu ứng phụ vô hạn; tốn tài nguyên |
| **C. Retry có giới hạn + phân loại lỗi (Chọn)** | Cân bằng; tránh lặp bước không an toàn |
| D. Retry tự động mọi bước | Nguy hiểm với bước có tác dụng phụ (POST thanh toán) |

## 3. Decision (đề xuất)

1. **Tách bộ đếm:** giữ `attempts` = số lượt chạy; thêm `failure_count` = số lần lỗi
   (hoặc dùng `attempts - số lần release`). Release do shutdown **không** tăng
   `failure_count`.
2. **Phân loại lỗi** (trong domain): lỗi mạng/timeout/HTTP 5xx = retryable; HTTP 4xx,
   validation, lỗi cấu hình = non-retryable.
3. Khi job `FAILED` và lỗi retryable và `failure_count < max_attempts`:
   - đặt `PENDING`, `next_retry_at = NOW() + backoff(failure_count)` (exponential + jitter).
   - Worker claim chỉ lấy `PENDING` có `next_retry_at IS NULL OR next_retry_at <= NOW()`
     (đã có sẵn trong query).
4. `max_attempts` đọc từ `executions.max_attempts` (cho phép override theo workflow sau này).
5. Bước có tác dụng phụ không lặp được: đánh dấu `retrySafe: false` trong config (Zod),
   retry sẽ dừng ở bước đó và báo `NON_RETRYABLE`.
6. API trả thêm `failureCount`, `nextRetryAt`, `attempts` trong execution detail (đã có mapper).
7. Reaper (worker chết) tăng `failure_count` vì không rõ bước cuối đã làm gì; chỉ retry khi
   bước là `retrySafe`.

## 4. Consequences

### Tích cực
- Lỗi tạm thời tự phục hồi; deploy không còn làm cạn `max_attempts`.
- Không lặp mù quáng bước có tác dụng phụ.
- `attempts`/`max_attempts`/`next_retry_at` cuối cùng có ngữ nghĩa rõ ràng.

### Tiêu cực & Biện pháp kiểm soát
- **At-least-once vẫn còn:** retry lặp lại bước đã chạy một phần. *Kiểm soát:* `retrySafe`
  và idempotency key ở server đích.
- **Migration:** cần thêm `failure_count` (NOT NULL DEFAULT 0) và backfill từ dữ liệu cũ
  (không hoàn hảo; chấp nhận 0 cho row cũ).
- **Backoff có thể làm chậm phản hồi** của workflow; cấu hình được.

## 5. Revisit Trigger

1. Cần DLQ hoặc retry theo từng loại bước phức tạp hơn.
2. Cần priority/rate-limit (chuyển queue — ADR-002 Revisit).
3. Cần resume từ bước cuối thay vì chạy lại từ đầu (ADR-003 Revisit).

## 6. Ghi chú triển khai (2026-12-11)

Đã triển khai phần lõi của quyết định, không đổi hướng:

- Thêm `executions.failure_count` (default 0), tách khỏi `attempts`. Release do shutdown
  không tăng `failure_count`; reaper tăng 1 khi thu hồi job.
- `StepExecutionError` mang cờ `retryable`: HTTP 5xx/mạng = retryable; 3xx/4xx và lỗi cấu hình
  (bước kế tiếp không tồn tại, vượt 100 bước) = không retry.
- `finishExecution` (infrastructure) ghi kết quả + event outbox trong cùng transaction:
  - lỗi retryable và `failure_count + 1 < max_attempts` → `PENDING`, `next_retry_at = now + backoff`
    (1s, 2s, 4s… trần 60s), tăng `failure_count`, tăng `lock_version`;
  - ngược lại → `FAILED`/`SUCCEEDED`, set `finished_at`, xoá `next_retry_at`.
- API trả thêm `failureCount` và `nextRetryAt`.
- Chưa làm: `retrySafe` theo từng bước và retry tự động cho job bị reaper thu hồi (vẫn FAILED).
