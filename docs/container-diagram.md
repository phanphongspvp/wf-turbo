# Container Diagram (C4 — Level 2) — V1

**Phạm vi:** các thành phần chạy độc lập bên trong Workflow Automation System, phiên bản V1.

```mermaid
flowchart TB
    User["👤 Người dùng"]

    subgraph APP["Workflow Automation System"]
        direction TB
        Web["Web App<br/>[React + Vite SPA]<br/>Quản lý workflow, xem lịch sử"]
        API["API Server<br/>[Node.js + Fastify]<br/>CRUD workflow, chạy thủ công"]
        Scheduler["Scheduler<br/>[Node.js process — 1 instance]<br/>Tìm lịch đến hạn, tạo execution"]
        Worker["Worker<br/>[Node.js process]<br/>Chạy các step, retry, gửi thông báo"]
        DB[("PostgreSQL<br/>Workflow, Schedule, Execution<br/>+ bảng execution làm job queue")]
    end

    Site["Website / HTTP API bên ngoài"]
    Drive["Google Drive"]
    Email["Email Service"]
    Telegram["Telegram Bot API"]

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
| **Scheduler là container riêng, chạy 1 instance** | Tách biệt với API; tránh chạy trùng khi scale API | Cần high availability, khi đó dùng lock/leader election + unique `(schedule_id, scheduled_at)` |
| **API, Scheduler, Worker dùng chung codebase**, nhiều entrypoint | Modular Monolith, không phải Microservices | — |

## V2 (dự kiến)
Thêm `Redis + BullMQ` giữa API/Scheduler và Worker. Khi đó phải giải quyết dual write bằng **Transactional Outbox** và **Reconciler**.
