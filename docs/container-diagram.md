# Container Diagram (C4 — Level 2) — V1

**Phạm vi:** các thành phần chạy độc lập bên trong Workflow Automation System, phiên bản V1.

```mermaid
flowchart TB
    User["👤 Người dùng"]

    subgraph APP["Workflow Automation System"]
        direction TB
        Web["Web App<br/>[Kế hoạch — chưa có code]<br/>React + Vite SPA"]
        API["API Server<br/>[Node.js + Fastify]<br/>CRUD workflow, secret, chạy thủ công"]
        Scheduler["Scheduler<br/>[Kế hoạch Phase 4C — chưa có code]<br/>Tìm lịch đến hạn, tạo execution"]
        Worker["Worker<br/>[Node.js process]<br/>Chạy các step, retry"]
        DB[("PostgreSQL<br/>Workflow, Schedule, Execution, Secret<br/>+ execution làm job queue + event_outbox")]
    end

    Site["Website / HTTP API bên ngoài"]
    Drive["Google Drive<br/>(kế hoạch)"]
    Email["Email Service<br/>(kế hoạch)"]
    Telegram["Telegram Bot API<br/>(kế hoạch)"]

    User -->|"Quản lý workflow [HTTPS]"| Web
    Web -->|"Gọi API [JSON/HTTPS]"| API
    API -->|"Đọc/ghi workflow;<br/>tạo execution PENDING [SQL]"| DB
    Scheduler -->|"Đọc lịch đến hạn;<br/>tạo execution PENDING [SQL]"| DB
    Worker -->|"Lấy job (SKIP LOCKED), đọc definition,<br/>cập nhật trạng thái [SQL]"| DB

    Worker -->|"Tải tài liệu [HTTP]"| Site
    Worker -->|"Upload file [Drive API]"| Drive
    Worker -->|"Gửi thông báo [SMTP/API]"| Email
    Worker -->|"Gửi thông báo [Bot API]"| Telegram
```

## Quyết định chính
| Quyết định | Lý do | Xem lại khi |
|---|---|---|
| **V1 không dùng Redis**; PostgreSQL vừa lưu dữ liệu vừa làm job queue | Tạo execution `PENDING` cũng là enqueue, nên không có dual write. Bớt một hệ thống phải vận hành (Bài 1, roadmap mục 3.1) | V2: cần delay/priority/rate-limit, hoặc lượng job lớn, thì chuyển sang Redis + BullMQ |
| **Scheduler là container riêng (kế hoạch)** | Tách biệt với API; tránh chạy trùng khi scale API | Cần high availability, khi đó dùng lock/leader election + unique `(schedule_id, scheduled_at)` |
| **API, Scheduler, Worker dùng chung codebase**, nhiều entrypoint | Modular Monolith, không phải Microservices | — |
| **Event xuyên tiến trình qua transactional outbox** (ADR-008) | Event ghi cùng transaction nghiệp vụ, dispatcher phát sau — không mất event khi process chết | Khi tách module thành service hoặc cần broker ngoài |

## V2 (dự kiến)
Thêm `Redis + BullMQ` giữa API/Scheduler và Worker. **Transactional Outbox + Reconciler đã có từ ADR-008**, tiếp tục dùng để chống dual write và phát hiện execution bị kẹt.
