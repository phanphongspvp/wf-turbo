# ADR-003: Vòng đời Job — Concurrency Policy, Hủy Execution và Lease/Reaper

- **Trạng thái:** Accepted
- **Ngày:** 2026-12-10
- **Liên quan:** [002-database-choice.md](./002-database-choice.md), [error-convention.md](../api/error-convention.md), [indexing-strategy.md](../database/indexing-strategy.md)

---

## 1. Context (Bối cảnh)

V1 dùng bảng `executions` làm job queue (ADR-002): API ghi `PENDING`, Worker claim bằng `FOR UPDATE SKIP LOCKED` rồi chuyển `RUNNING`, chạy xong ghi `SUCCEEDED`/`FAILED` có kiểm tra `lock_version`. Có ba lỗ hổng:

1. **Chạy chồng không kiểm soát.** `startExecution` không kiểm tra workflow có execution nào đang `PENDING`/`RUNNING`. Bấm chạy N lần thì có N execution; với nhiều Worker chúng chạy song song (vd: gọi cùng một API thanh toán N lần). Khi có Scheduler (Phase 4C), lịch chạy dày hơn thời gian chạy sẽ làm execution dồn ứ không hết. Mã lỗi `CONCURRENT_LIMIT_EXCEEDED` đã được dự tính trong `error-convention.md` nhưng chưa được dùng.
2. **Job kẹt vĩnh viễn.** Worker chết (`kill -9`, OOM, mất điện, `docker stop` quá 10 giây) khi đang `RUNNING` thì không ai trả job lại. Query claim chỉ lấy `PENDING`, `canRetryExecution` chỉ cho `FAILED`, còn `timeoutMs` chỉ là timer trong tiến trình đã chết. Index `idx_executions_stuck_running` đã được tạo cho một "Reconciler" nhưng chưa có code dùng.
3. **Hủy chỉ "trên giấy".** `cancelActiveByWorkflow` (khi xóa workflow) đặt `CANCELLED` và tăng `lock_version`, nên kết quả cuối không bị ghi đè; nhưng Worker không biết mình bị hủy và vẫn chạy các bước còn lại, kể cả gọi HTTP ra ngoài. User cũng chưa có API để tự hủy.

Lỗ hổng 1 và 2 cộng hưởng với nhau: nếu chặn chạy chồng mà không cứu được job kẹt, **một job kẹt sẽ khóa vĩnh viễn cả workflow**.

---

## 2. Options Considered (Các phương án đã cân nhắc)

### 2.1. Chính sách chạy chồng

| Phương án | Mô tả | Đánh giá |
|---|---|---|
| A. Giữ ALLOW cho mọi workflow | Như V1 | Không chặn được trường hợp nguy hiểm (trừ tiền, đồng bộ dữ liệu) |
| B. FORBID cố định toàn hệ thống | Luôn chỉ 1 execution hoạt động / workflow | Chặn mất các workflow vốn độc lập từng lần chạy |
| **C. Mỗi workflow tự chọn ALLOW / FORBID / REPLACE, mặc định FORBID (Chọn)** | Mô hình `concurrencyPolicy` của Kubernetes CronJob | Linh hoạt; mặc định an toàn |

Cách thực thi FORBID:
- *Kiểm tra trong code rồi insert:* bị race — hai request cùng lúc đều thấy "không có" và cùng insert (giống lỗi idempotency đã sửa ở commit `0e17060`).
- **Partial unique index ở DB (Chọn):** DB là nơi duy nhất thấy được mọi transaction đồng thời.

### 2.2. Phát hiện Worker chết

| Phương án | Đánh giá |
|---|---|
| Timeout cố định theo thời gian chạy tối đa | Workflow tối đa 100 bước × delay 60 giây ≈ 100 phút ⇒ Worker chết phải chờ 100 phút mới được cứu |
| **Lease ngắn + heartbeat (Chọn)** | Lease 30 giây, gia hạn mỗi 10 giây ⇒ phát hiện trong ~30 giây mà job dài vẫn chạy được. Đây là mô hình *visibility timeout* của SQS / *lock duration* của BullMQ |

Heartbeat gửi từ `setInterval` chạy song song với runner, **không** gửi giữa các bước: một bước `delay` 60 giây hoặc HTTP 30 giây nằm gọn trong một bước, gửi giữa các bước sẽ không kịp gia hạn.

### 2.3. Xử lý job hết lease

| Phương án | Đánh giá |
|---|---|
| Trả về `PENDING` để chạy lại tự động | Job chạy dở có thể đã gây hiệu ứng phụ (`POST /charge` thành công nhưng chưa kịp ghi kết quả) ⇒ chạy lại tự động gây lặp hiệu ứng phụ |
| **Đánh `FAILED` (Chọn)** | User thấy lỗi và tự quyết định retry. Retry tự động có backoff để dành cho Phase 5 |

Chạy lại (retry) luôn bắt đầu từ bước đầu tiên. Resume từ bước dở dang cần lưu `outputs` của từng bước, thuộc chủ đề "Resume Execution" của Phase 4A.

### 2.4. Nơi chạy Reaper

| Phương án | Đánh giá |
|---|---|
| Tiến trình riêng | Thêm một thứ phải vận hành; chết thì không ai cứu |
| **Mỗi Worker tự quét trước khi claim (Chọn)** | Không thêm tiến trình. Nhiều Worker cùng quét không cứu trùng nhờ `FOR UPDATE SKIP LOCKED` |

---

## 3. Decision (Quyết định)

### 3.1. Concurrency Policy

- Thêm cột `workflows.concurrency_policy` (`ALLOW` | `FORBID` | `REPLACE`), `NOT NULL DEFAULT 'FORBID'`. API tạo/sửa workflow nhận trường tùy chọn `concurrencyPolicy`.
- **Chụp policy vào execution** như cách chụp `workflow_snapshot`: thêm cột `executions.concurrency_policy`. Lý do: partial index không tham chiếu được bảng khác, và execution phải chạy theo luật tại thời điểm trigger.
- Partial unique index:
  ```sql
  CREATE UNIQUE INDEX uq_executions_active_per_workflow
      ON executions (workflow_id)
      WHERE status IN ('PENDING', 'RUNNING')
        AND concurrency_policy IN ('FORBID', 'REPLACE');
  ```
- Thứ tự kiểm tra trong `startExecution`: (1) `Idempotency-Key` trùng ⇒ trả execution cũ; (2) workflow `isActive`; (3) áp policy:
  - **ALLOW:** insert như V1.
  - **FORBID:** insert; vi phạm unique index ⇒ `409 CONCURRENT_LIMIT_EXCEEDED`, `details` chứa `activeExecutionId`.
  - **REPLACE:** trong **một transaction**: hủy execution đang hoạt động (đặt `CANCELLED`, tăng `lock_version`) rồi insert execution mới. Hai REPLACE đồng thời: transaction thua dính unique violation ⇒ trả `409 CONCURRENT_LIMIT_EXCEEDED`, client gửi lại.
- **Retry** tạo execution mới với snapshot **và policy của execution gốc**, chịu cùng luật trên. Với FORBID, đang có execution hoạt động thì retry bị `409`; user phải hủy trước.

### 3.2. Hủy Execution

- `POST /api/v1/executions/:id/cancel`:
  - Chỉ cho `PENDING`/`RUNNING` (dùng `canCancelExecution` sẵn có trong `domain/`). Trạng thái khác ⇒ `409 EXECUTION_NOT_CANCELLABLE` (mã mới, bổ sung vào `error-convention.md`).
  - Đặt `CANCELLED`, `finished_at`, tăng `lock_version` trong một câu `UPDATE ... WHERE status IN (...)`; trả `200` với trạng thái mới.
  - Kiểm tra quyền sở hữu như các endpoint execution khác.
- Hủy giải phóng slot FORBID ngay lập tức (row ra khỏi partial index). Worker đang chạy job đó dừng ở lần heartbeat kế tiếp (mục 3.3).

### 3.3. Lease, Heartbeat, Reaper

- **Lease:** tái sử dụng cột `locked_at` làm "thời điểm heartbeat cuối", không thêm cột. Job coi là mất chủ khi `status = 'RUNNING' AND locked_at < NOW() - 30s`, khớp với index `idx_executions_stuck_running (locked_at) WHERE status = 'RUNNING'` có sẵn.
- **Heartbeat** mỗi 10 giây trong lúc chạy job:
  ```sql
  UPDATE executions SET locked_at = NOW()
  WHERE id = $id AND status = 'RUNNING' AND lock_version = $lockVersion;
  ```
  Heartbeat **không** tăng `lock_version`. Cập nhật 0 dòng nghĩa là job không còn thuộc Worker này — vì bị hủy, bị REPLACE, hoặc bị Reaper thu hồi (Worker "zombie") — ⇒ Worker hủy `AbortController` của job.
- **Dừng hợp tác (cooperative cancellation):** use-case truyền `AbortSignal` xuống `WorkflowRunner`; runner kiểm tra signal trước mỗi bước, và chuyển signal vào port HTTP client và delay để cắt ngang chờ. Khi bị hủy, runner không ghi thêm step/log và không gọi `markFinished`. `AbortSignal` là chuẩn Web/Node, không phải thư viện I/O, nên `domain/` vẫn thuần.
- **Reaper**, mỗi Worker chạy trước mỗi lần claim:
  ```sql
  WITH stuck AS (
    SELECT id FROM executions
    WHERE status = 'RUNNING' AND locked_at < NOW() - INTERVAL '30 seconds'
    FOR UPDATE SKIP LOCKED
  )
  UPDATE executions e SET status = 'FAILED', finished_at = NOW(), locked_at = NULL,
         lock_version = e.lock_version + 1,
         error_message = 'Worker mất kết nối (hết lease), job bị đánh dấu thất bại.'
  FROM stuck WHERE e.id = stuck.id
  RETURNING e.id, e.workflow_id;
  ```
  Cùng lúc đánh `FAILED` các `execution_steps` còn `RUNNING` của những execution đó, và phát event `execution.failed` cho từng job như khi fail bình thường.
- Hằng số `LEASE_MS = 30_000`, `HEARTBEAT_MS = 10_000` đặt trong code worker (không thêm biến môi trường ở bước này).

### 3.4. Phạm vi và thứ tự triển khai

1. **Commit 1:** concurrency policy (migration + index), REPLACE, API hủy, mã lỗi mới, cập nhật OpenAPI và error-convention.
2. **Commit 2:** heartbeat, `AbortSignal` xuyên runner và ports, reaper.

Giữa hai commit, hủy một execution `RUNNING` vẫn chỉ "trên giấy" như V1.

---

## 4. Consequences (Hệ quả & Đánh đổi)

### Tích cực
- Workflow mặc định không bao giờ chạy chồng; luật được DB đảm bảo kể cả khi nhiều API instance nhận request đồng thời.
- Job kẹt tự được gỡ trong ~30–40 giây, nên FORBID không thể khóa vĩnh viễn một workflow.
- Một câu heartbeat xử lý chung ba tình huống: hủy, REPLACE và Worker zombie.
- User tự hủy được execution.

### Tiêu cực & Biện pháp kiểm soát
- **Hành vi mặc định thay đổi:** workflow có sẵn chuyển sang FORBID, client đang bấm chạy liên tục sẽ nhận `409`.
  - *Kiểm soát:* ghi rõ trong OpenAPI; user đổi sang `ALLOW` nếu cần.
- **Migration dữ liệu cũ:** có thể đã tồn tại nhiều execution `PENDING`/`RUNNING` cùng workflow, khiến tạo unique index thất bại.
  - *Kiểm soát:* cột `executions.concurrency_policy` được backfill `'ALLOW'` cho mọi row cũ (chúng được tạo theo luật ALLOW), nên không rơi vào index. Code luôn ghi giá trị tường minh cho row mới.
- **Đổi policy khi đang có execution hoạt động:** đổi từ ALLOW sang FORBID, các execution ALLOW cũ không nằm trong index, nên một execution FORBID mới vẫn chạy song song với chúng. Chấp nhận: luật áp từ lần trigger sau.
- **At-least-once vẫn còn:** Worker chết sau khi gọi HTTP thành công nhưng trước khi ghi kết quả; user retry thì bước đó chạy lại. ADR này chỉ tránh việc *tự động* chạy lại; tính idempotent của từng bước là trách nhiệm của API đích.
- **Hủy không tức thời:** HTTP call đang bay chỉ bị cắt khi Worker nhận được tín hiệu (heartbeat ≤ 10 giây). Request đã tới server đích có thể vẫn được xử lý ở phía đó.
- **Tải DB tăng:** mỗi job đang chạy thêm 1 `UPDATE`/10 giây, mỗi vòng poll thêm 1 query reaper chạy trên partial index. Không đáng kể với quy mô cá nhân.
- **Worker bị đóng băng lâu hơn 30 giây** (GC pause, laptop ngủ) bị coi là chết dù vẫn sống: job đánh `FAILED`; khi tỉnh lại, Worker phát hiện qua heartbeat và dừng, `markFinished` bị chặn bởi `lock_version`.
- `attempts` / `max_attempts` / `next_retry_at` tiếp tục chưa được dùng cho retry tự động.

---

## 5. Revisit Trigger (Điều kiện xem lại quyết định)

1. Cần **retry tự động** khi worker chết hoặc bước lỗi (Phase 5): xem lại mục 2.3, bổ sung backoff và phân loại bước an toàn để chạy lại.
2. Cần **resume** từ bước dở dang thay vì chạy lại từ đầu (Phase 4A).
3. Cần giới hạn **N > 1** execution song song mỗi workflow, hoặc giới hạn theo user: partial unique index không biểu diễn được, phải chuyển sang bảng đếm slot hoặc advisory lock.
4. Chuyển queue sang **Redis/BullMQ** (ADR-002 Revisit Trigger): lease/heartbeat chuyển sang cơ chế lock của BullMQ, còn policy vẫn giữ ở PostgreSQL.

---

## 6. Ghi chú triển khai (2026-12-10)

Bổ sung khi triển khai §3.3, không thay đổi quyết định:

1. **Runner đóng bước đang chạy dở khi bị dừng.** §3.3 ghi "không ghi thêm step/log"; khi triển khai, runner vẫn ghi **đúng một** cập nhật: đánh `FAILED` bước của chính nó đang chạy dở (lý do: "Bước bị dừng: Execution đã bị hủy hoặc worker mất lease."). Nếu không, execution bị hủy sẽ để lại một `execution_step` ở `RUNNING` vĩnh viễn (reaper chỉ dọn bước của execution nó thu hồi). Runner không ghi log và không gọi `markFinished`.
2. **Thời hạn lease là cấu hình của queue**, không phải hằng số rời trong worker: `new PostgresJobQueue(LEASE_MS)` tại composition root `execution/index.ts` (`LEASE_MS = 30_000`); heartbeat chạy mỗi `leaseMs / 3` (= 10 giây). Giống *visibility timeout* là thuộc tính của queue SQS, và cho phép test dùng lease ngắn.
3. Heartbeat và điều kiện hết lease đều dùng `NOW()` của PostgreSQL, tránh lệch đồng hồ giữa các máy chạy Worker.

## 7. Bổ sung: trạng thái `CANCELLED` cho step (2026-12-10)

Phát hiện khi test thủ công: hủy một execution khi worker **đã chết** để lại bước dở dang ở `RUNNING` mãi, vì không còn worker nào đóng nó, còn reaper chỉ quét execution đang `RUNNING`. Mục này thay thế cách đóng bước ở §6.1:

1. **Thêm `CANCELLED` vào trạng thái step.** Bước bị cắt ngang do execution bị hủy được ghi là `CANCELLED`, để phân biệt với bước lỗi thật (`FAILED`).
2. **Bên nào đưa execution ra khỏi `RUNNING` thì bên đó đóng các bước dở dang, trong cùng transaction:**
   - API hủy, REPLACE, hoặc xóa workflow đánh các bước `RUNNING` thành `CANCELLED`.
   - Reaper vẫn đánh chúng thành `FAILED` như trước.
3. **Runner bị abort chỉ đóng bước của mình nếu bước đó vẫn còn `RUNNING`.** Trường hợp này xảy ra khi runner bắt đầu bước mới sau thời điểm API đã hủy. Trạng thái được chọn theo execution: `CANCELLED` nếu execution đã bị hủy, ngược lại `FAILED` (worker zombie). Runner không ghi đè bước mà API hoặc reaper đã đóng.
4. Bước đã `SUCCEEDED` giữ nguyên, và các bước chưa bắt đầu thì không có dòng nào trong `execution_steps`. Hủy **không phải rollback**: hiệu ứng phụ của bước đã chạy không được hoàn tác. Hoàn tác cần bước bù theo mô hình Saga, nằm ngoài phạm vi ADR này.
