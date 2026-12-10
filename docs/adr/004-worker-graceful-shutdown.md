# ADR-004: Graceful Shutdown của Worker

- **Trạng thái:** Accepted
- **Ngày:** 2026-12-10
- **Liên quan:** [003-job-lifecycle.md](./003-job-lifecycle.md)

---

## 1. Context (Bối cảnh)

Worker dừng có chủ đích khi deploy, scale giảm hoặc restart. Hệ thống điều phối gửi `SIGTERM`, chờ một khoảng grace period (`docker stop`: 10 giây, Kubernetes: 30 giây) rồi gửi `SIGKILL`, tín hiệu không bắt được.

Hiện tại (`src/entrypoints/worker.ts`) worker nhận `SIGTERM`/`SIGINT` chỉ bật cờ `isShuttingDown`, ngừng claim job mới rồi **chờ vô hạn** job đang chạy. Với job dài hơn grace period (ví dụ bước delay 60 giây):

```
t=0s    SIGTERM  → worker chờ job
t=10s   SIGKILL  → worker chết, job vẫn RUNNING
t=~40s  reaper   → FAILED "Worker mất kết nối (hết lease)"   (ADR-003 §3.3)
```

Không có gì hỏng thật nhưng **mỗi lần deploy đều có job bị fail oan**, và user phải retry thủ công. Ngoài ra, worker đang ngủ giữa hai lần poll phải ngủ hết 1 giây mới thấy cờ.

---

## 2. Options Considered (Các phương án đã cân nhắc)

### 2.1. Xử lý job đang chạy khi nhận SIGTERM

| Phương án | Mô tả | Đánh giá |
|---|---|---|
| A. Drain | Chờ job xong (như hiện tại) | Job dài hơn grace period vẫn bị SIGKILL ⇒ fail oan |
| B. Release | Abort job, trả về `PENDING` cho worker khác chạy lại | User không thấy lỗi; các bước đã chạy sẽ **chạy lại** (at-least-once) |
| C. Fail nhanh | Abort job, đánh `FAILED` "worker shutdown" | Không chạy lặp, nhưng user vẫn phải retry thủ công |
| **D. Drain có deadline rồi Release (Chọn)** | Chờ tối đa 3 giây; job chưa xong thì làm như B | Job ngắn kịp xong nên không chạy lặp; chỉ job dài mới bị release |

**Vì sao chấp nhận chạy lại (khác với reaper của ADR-003 vẫn đánh FAILED):** hệ thống hiện chưa có bước nào có tác dụng phụ quan trọng (tính tiền, gửi thông báo không thể thu hồi). Việc đảm bảo một bước chạy lặp không gây hậu quả (idempotency) là trách nhiệm của nghiệp vụ hoặc server đích (ví dụ header `Idempotency-Key` của Stripe), engine không tự biết được. Reaper giữ nguyên FAILED vì worker chết đột ngột không rõ bước cuối đã làm được gì, còn shutdown là tình huống có kiểm soát và chủ động.

### 2.2. Bản ghi step khi một execution được chạy nhiều lượt

Release rồi chạy lại từ đầu sẽ tạo thêm các dòng `execution_steps` trùng `stepKey` với lượt trước.

| Phương án | Đánh giá |
|---|---|
| Giữ các dòng cũ, không đánh dấu lượt | Không cần migration nhưng phải đọc thứ tự thời gian mới phân biệt được lượt |
| Xóa các dòng của lượt cũ | Mất lịch sử, trái nguyên tắc không xóa dữ liệu lịch sử |
| **Thêm cột `attempt` vào `execution_steps` (Chọn)** | Tường minh, UI nhóm được theo lượt; cần một migration nhỏ, chấp nhận được vì hệ thống còn nhỏ |

---

## 3. Decision (Quyết định)

### 3.1. Trình tự shutdown

1. Nhận `SIGTERM`/`SIGINT` → ngừng claim job mới ngay; nếu đang ngủ giữa hai lần poll thì **đánh thức ngay**.
2. Nếu có job đang chạy: chờ tối đa **3 giây** (hằng số `SHUTDOWN_DRAIN_MS` trong `worker.ts`; nhỏ hơn 10 giây của `docker stop` để còn thời gian release và đóng DB).
3. Hết deadline mà job chưa xong → abort bằng `AbortSignal` có sẵn (ADR-003) với lý do "worker shutdown".
4. Runner đóng bước đang chạy dở thành `FAILED` với lý do *"Worker shutdown, job được trả về hàng đợi."* (lý do lấy từ `signal.reason`).
5. **Release** job:
   ```sql
   UPDATE executions
   SET status = 'PENDING', locked_at = NULL, lock_version = lock_version + 1
   WHERE id = $1 AND status = 'RUNNING' AND lock_version = $2
   ```
   Điều kiện `status`/`lock_version` đảm bảo chỉ release job worker **còn sở hữu**. Nếu job vừa bị hủy hoặc REPLACE (0 dòng) thì giữ nguyên trạng thái đó.
6. `prisma.$disconnect()` rồi thoát.
7. Nhấn Ctrl+C lần 2: không xử lý thêm, vẫn chờ trình tự trên hoàn tất (đã bị giới hạn bởi deadline ở bước 2).

Không đổi hành vi reaper: worker chết đột ngột vẫn bị đánh `FAILED` sau khi hết lease.

### 3.2. Lượt chạy (`attempt`)

- `executions.attempts` giữ nguyên cơ chế hiện có: **tăng 1 mỗi lần job được claim**. Ý nghĩa được chốt là *"số lượt chạy"*, không phải số lần lỗi.
- Thêm `execution_steps.attempt INT NOT NULL DEFAULT 1`, gán bằng `executions.attempts` của lượt đang chạy khi tạo bản ghi step. Dòng cũ nhận giá trị mặc định 1.
- API chi tiết execution trả thêm trường `attempt` cho mỗi step.

---

## 4. Consequences (Hệ quả & Đánh đổi)

### Tích cực
- Deploy không còn làm job fail oan: job ngắn chạy xong trong deadline, job dài được worker khác chạy lại.
- Worker thoát trong khoảng 3 giây cộng thời gian release, dưới grace period của Docker/Kubernetes.
- Lịch sử step phân biệt rõ từng lượt chạy.

### Tiêu cực & Biện pháp kiểm soát
- **At-least-once khi shutdown:** các bước của job dài có thể chạy lại. Chấp nhận vì chưa có nghiệp vụ nhạy cảm; xem mục 5.
- **Deploy liên tục có thể làm một job dài bị release mãi.** Chưa giới hạn số lượt; sẽ xử lý cùng retry policy ở Phase 5.
- **Chạy trong Docker bằng `npm run ...`** có thể không chuyển tiếp `SIGTERM` tới Node, khiến cả cơ chế này không chạy. Khi đóng gói Docker phải chạy thẳng `node` (hoặc `exec`/`tini`). Ngoài phạm vi ADR này.

---

## 5. Revisit Trigger (Điều kiện xem lại quyết định)

- Có bước mang tác dụng phụ không được lặp (thanh toán, gửi email/thông báo): cần truyền idempotency key ổn định xuống bước, hoặc đổi sang fail nhanh cho loại bước đó.
- Phase 5 thêm retry policy dùng `maxAttempts`: cần một bộ đếm số lần **lỗi** riêng, tách khỏi `attempts` (số lượt chạy).
- Có job thường xuyên dài hơn grace period: cân nhắc resume từ bước cuối đã `SUCCEEDED` thay vì chạy lại từ đầu.

---

## 6. Ghi chú triển khai (2026-12-10)

- Thời gian drain nằm ở entrypoint (`worker.ts`): hết 3 giây thì kích hoạt `stopSignal` truyền vào `processNextJob(stopSignal)`. Use-case không biết con số 3 giây, chỉ biết "stopSignal kích hoạt → abort rồi release".
- Lý do dừng của bước được truyền qua `AbortController.abort(reason)`; runner dùng `reason` nếu là chuỗi, ngược lại giữ thông báo mặc định của ADR-003.
- Release ghi thêm một log `WARN` "Worker shutdown, job được trả về hàng đợi. (lượt N)" để lịch sử execution giải thích được vì sao có lượt 2.
- Kiểm chứng thủ công: worker nhận `SIGTERM` giữa bước delay 8 giây, thoát sau ~3,06 giây, job về `PENDING`; worker khác chạy lại thành `SUCCEEDED` với `attempts = 2`.
