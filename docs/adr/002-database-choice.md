# ADR-002: Chọn PostgreSQL làm cơ sở dữ liệu chính và job queue cho V1

- **Trạng thái:** Accepted
- **Ngày:** 2026-12-05
- **Liên quan:** [container-diagram.md](../container-diagram.md), [001-modular-monolith.md](./001-modular-monolith.md)

---

## 1. Context (Bối cảnh)

Hệ thống cần lưu trữ dữ liệu có quan hệ chặt chẽ (`users`, `workflows`, `workflow_steps`, `executions`, `execution_steps`, `execution_logs`, `schedules`) để đảm bảo tính toàn vẹn và khả năng truy vết lịch sử thực thi.

Đồng thời, hệ thống có nhiều process chạy song song (`API Server`, `Scheduler`, `Worker`) cùng đọc/ghi dữ liệu và cần một cơ chế hàng đợi (job queue) để Worker lấy các `Execution` ở trạng thái `PENDING` ra thực thi bất đồng bộ.

Ràng buộc ở V1:
- 1 developer vận hành trên máy chủ nhỏ.
- Dữ liệu không được mất khi ứng dụng restart.
- Hạn chế số lượng hệ thống hạ tầng phải vận hành và tránh độ phức tạp phân tán (như bài toán dual write) ở phiên bản đầu tiên.

---

## 2. Options Considered (Các phương án đã cân nhắc)

### Phương án A: PostgreSQL làm DB chính + kiêm job queue ở V1 (Chọn)
- **Ưu điểm:**
  - ACID transaction, khóa ngoại và unique constraint đảm bảo toàn vẹn dữ liệu và chống duplicate execution (`(schedule_id, scheduled_at)`).
  - Hỗ trợ `JSONB` để lưu cấu hình linh hoạt cho từng loại Node (`HTTP Request`, `Condition`, `Delay`) ngay trong CSDL quan hệ.
  - Hỗ trợ ghi đồng thời tốt (MVCC) và `SELECT ... FOR UPDATE SKIP LOCKED` để nhiều Worker lấy job an toàn mà không bị trùng.
  - **Không có Dual Write:** tạo bản ghi `execution` với trạng thái `PENDING` đồng thời chính là enqueue job trong cùng một transaction.
  - Chỉ cần vận hành 1 hệ thống lưu trữ duy nhất ở V1.
- **Nhược điểm:**
  - Worker polling tạo thêm tải đọc/ghi lên DB và độ trễ nhận job phụ thuộc chu kỳ poll.
  - Phải thêm một số trường kỹ thuật phục vụ hàng đợi vào bảng và tự xây các tính năng queue nâng cao nếu cần.

### Phương án B: PostgreSQL + Redis (BullMQ) ngay từ V1
- **Ưu điểm:** Queue chuyên dụng tốc độ cao, có sẵn delayed job, priority, rate-limit, dead-letter queue; giảm tải polling cho DB.
- **Nhược điểm:** Phải vận hành thêm Redis ngay từ đầu và lập tức đối mặt với bài toán **Dual Write** (ghi DB thành công nhưng push Redis lỗi), buộc phải dựng Transactional Outbox + Reconciler trước khi có sản phẩm V1 chạy được.

### Phương án C: MongoDB hoặc SQLite
- **MongoDB:** Phù hợp dữ liệu schema biến thiên mạnh và ít quan hệ/join, nhưng yếu hơn về ràng buộc quan hệ chặt giữa Workflow–Execution–Schedule và tính quen thuộc của stack đã chọn.
- **SQLite:** Nhẹ nhưng khóa ghi ở mức toàn bộ file DB (chỉ 1 writer tại một thời điểm) và không hỗ trợ `FOR UPDATE SKIP LOCKED`, không phù hợp khi có nhiều process (`API`, `Scheduler`, `Worker`) ghi đồng thời.

---

## 3. Decision (Quyết định)

Chọn **PostgreSQL** (Phương án A) làm cơ sở dữ liệu duy nhất cho V1:
- Lưu toàn bộ dữ liệu nghiệp vụ (kết hợp quan hệ chuẩn + cột `JSONB` cho cấu hình từng Node).
- Kiêm vai trò job queue ở V1: `API` / `Scheduler` tạo `execution` với trạng thái `PENDING`; `Worker` chủ động lấy job bằng `SELECT ... FOR UPDATE SKIP LOCKED`.
- Tách riêng lớp truy cập hàng đợi sau một **interface (port)** trong module `Execution` để sau này có thể thay thế implementation từ Postgres Queue sang BullMQ mà không sửa nghiệp vụ.

---

## 4. Consequences (Hệ quả & Đánh đổi)

### Tích cực
- Loại bỏ hoàn toàn lỗi Dual Write ở V1; dữ liệu và trạng thái job luôn đồng bộ trong một ACID transaction.
- Giảm chi phí vận hành và thời gian setup hạ tầng cho 1 developer.
- Dễ kiểm chứng và truy vết trạng thái Execution trực tiếp bằng SQL.

### Tiêu cực & Biện pháp kiểm soát
- **Tăng tải lên PostgreSQL do Worker polling & cập nhật trạng thái liên tục (table bloat / vacuum):**
  - *Kiểm soát:* Đặt chu kỳ poll hợp lý (vd: 1–2 giây), đánh index phù hợp cho truy vấn lấy job `PENDING` (Phase 2), theo dõi CPU/IOPS DB.
- **Độ trễ nhận job cao hơn queue push-based:** Chấp nhận được ở V1 với bài toán cá nhân.
- **Schema có thêm trường phục vụ queue** (như `locked_at`, `attempts`, `next_retry_at`):
  - *Kiểm soát:* Đóng gói truy vấn queue trong tầng infrastructure để không rò rỉ ra domain; sau này chuyển sang BullMQ có thể dọn gọn.
- **Không có sẵn các tính năng queue nâng cao** (priority, rate-limit, DLQ): Giữ scope V1 đơn giản, chỉ làm retry cơ bản.

---

## 5. Revisit Trigger (Điều kiện xem lại quyết định)

Viết ADR mới để bổ sung **Redis + BullMQ chạy song song với PostgreSQL** (PostgreSQL vẫn giữ vai trò Source of Truth, Redis làm Job Queue/Message Broker) khi xuất hiện **ít nhất một** trong các dấu hiệu sau:
1. **Nhu cầu tính năng queue nâng cao:** Cần delayed job chính xác, priority queue, rate limiting theo user/domain, hoặc dead-letter queue (mục tiêu V2).
2. **Áp lực tải lên DB:** Hoạt động polling/update trạng thái của nhiều Worker làm tăng CPU/IOPS của PostgreSQL hoặc ảnh hưởng latency của API CRUD.
3. **Yêu cầu độ trễ thấp:** Cần Worker nhận và chạy job gần như tức thời (dưới vài trăm mili giây) thay vì chờ chu kỳ poll.

> **Lưu ý khi chuyển sang V2:** Vì ghi vào 2 hệ thống (PostgreSQL + Redis), ADR mới bắt buộc phải đi kèm thiết kế chống Dual Write (**Transactional Outbox** + **Reconciler**).
