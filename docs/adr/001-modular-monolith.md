# ADR-001: Chọn kiến trúc Modular Monolith cho hệ thống

- **Trạng thái:** Accepted
- **Ngày:** 2026-12-05
- **Liên quan:** [container-diagram.md](../container-diagram.md)

---

## 1. Context (Bối cảnh)

Hệ thống **Personal Workflow & Job Automation Platform** cần hỗ trợ tạo Workflow, lên lịch, thực thi bất đồng bộ, retry và lưu lịch sử.

Các ràng buộc thực tế ở giai đoạn hiện tại (V1):
- **Nhân lực:** 1 developer tự thiết kế, triển khai và vận hành.
- **Hạ tầng:** Triển khai trên máy chủ tài nguyên nhỏ (single host / Docker Compose).
- **Tải & phạm vi:** Người dùng cá nhân, tải thấp; ưu tiên ra được V1 ổn định, dễ debug và học vững nền tảng System Design trước khi mở rộng.
- **Yêu cầu mở rộng tương lai:** Codebase vẫn cần đủ sạch để sau này có thể tách riêng một số phần nếu tải hoặc nhu cầu vận hành thay đổi.

---

## 2. Options Considered (Các phương án đã cân nhắc)

### Phương án A: Monolith phẳng (Simple Monolith)
- **Ưu điểm:** Khởi tạo nhanh nhất, ít quy ước.
- **Nhược điểm:** Không có ranh giới module rõ ràng; khi thêm Scheduler, Execution Engine, Retry, Notification sẽ nhanh chóng rối chéo thành "Big Ball of Mud", khó bảo trì và khó tách về sau.

### Phương án B: Modular Monolith (Chọn)
- **Ưu điểm:** Một codebase, một lần deploy, giao tiếp trong bộ nhớ đơn giản, dùng chung transaction DB; đồng thời chia module có ranh giới rõ ràng (`Auth`, `Workflow`, `Execution`, `Schedule`, `Notification`, `Shared`). Có thể tách process (`api.ts`, `worker.ts`, `scheduler.ts`) từ cùng codebase để cô lập việc chạy job dài mà chưa phải chịu chi phí Microservices.
- **Nhược điểm:** Phụ thuộc vào kỷ luật lập trình để giữ ranh giới module; vẫn chia sẻ chung DB và chung nhịp deploy.

### Phương án C: Microservices
- **Ưu điểm:** Scale độc lập từng service, cô lập lỗi hoàn toàn, phù hợp nhiều team deploy độc lập.
- **Nhược điểm:** Chi phí vận hành và phát triển quá lớn với 1 developer (network latency, timeout, partial failure, mất ACID transaction chung, phải dựng tracing/service discovery). Giải quyết vấn đề mà dự án chưa gặp phải.

---

## 3. Decision (Quyết định)

Chọn **Modular Monolith** (Phương án B):
- Tổ chức một codebase duy nhất chia theo các bounded module (`Auth`, `Workflow`, `Execution`, `Schedule`, `Notification`) và `Shared` (chỉ chứa hạ tầng kỹ thuật).
- Tách tiến trình chạy độc lập cho **API Server**, **Scheduler** (1 instance) và **Worker** bằng nhiều entrypoint từ cùng codebase để tránh chặn API và kiểm soát concurrency.
- Quy tắc giao tiếp: module khác chỉ gọi qua **public interface** (trả về DTO) hoặc **event** cho phản ứng phụ; không query trực tiếp bảng thuộc sở hữu của module khác.

---

## 4. Consequences (Hệ quả & Đánh đổi)

### Tích cực
- Tốc độ phát triển và debug cao; không có lỗi mạng giữa các module nghiệp vụ.
- Đảm bảo tính nhất quán dữ liệu bằng transaction trong cùng một PostgreSQL.
- Mở đường thuận lợi để tách dần từng module sang service riêng trong tương lai theo **Strangler Fig Pattern** (chạy song song rồi thay thế dần).

### Tiêu cực & Biện pháp kiểm soát
- **Rủi ro thoái hóa ranh giới module (Big Ball of Mud):** Vì nằm chung repo và chung DB nên dễ tiện tay import chéo hoặc query thẳng bảng của module khác.
  - *Kiểm soát:* Mỗi module chỉ export qua file công khai (`index.ts`), cài ESLint rule (`no-restricted-imports` / boundary rules) để chặn import nội bộ chéo module.
- **Chung bán kính ảnh hưởng (Blast Radius) ở tầng DB và nhịp deploy:** Một câu query nặng hoặc bug memory leak có thể ảnh hưởng diện rộng.
  - *Kiểm soát:* Tách Worker và Scheduler thành process riêng; thiết lập connection pool và timeout rõ ràng ở Phase 2–5.

---

## 5. Revisit Trigger (Điều kiện xem lại quyết định)

Chỉ xem xét tách một module thành service độc lập (và viết ADR mới) khi xuất hiện **ít nhất một** trong các dấu hiệu vận hành sau *(lưu ý: nghiệp vụ phức tạp đơn thuần sẽ giải quyết bằng Clean Architecture bên trong module, không phải lý do tách service)*:
1. **Scale hoặc tài nguyên khác hẳn:** Ví dụ `Execution` cần chạy code/step trong môi trường sandbox cách ly riêng hoặc cần chuyển sang ngôn ngữ khác (Go/Rust/Python) để tối ưu tài nguyên.
2. **Yêu cầu cô lập lỗi nghiêm ngặt:** Tải đột biến hoặc sự cố từ bên thứ ba (như `Notification` gửi email/Telegram) ảnh hưởng tới hệ thống chính dù đã xử lý bất đồng bộ qua queue.
3. **Thay đổi về tổ chức:** Dự án mở rộng thành nhiều team cần deploy và phát hành theo nhịp độc lập.
