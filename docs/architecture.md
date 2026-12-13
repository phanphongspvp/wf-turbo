# System Architecture Overview — V1

Tài liệu này tổng hợp kiến trúc phiên bản V1 của **Personal Workflow & Job Automation Platform**, kết nối các sơ đồ C4 và các quyết định kiến trúc (ADR).

## 1. Tài liệu liên quan

- **C4 Level 1 — System Context:** [system-context.md](./system-context.md)
- **C4 Level 2 — Container Diagram:** [container-diagram.md](./container-diagram.md)
- **C4 Level 3 — Component Diagram:** [component-diagram.md](./component-diagram.md)
- **ADR-001:** [001-modular-monolith.md](./adr/001-modular-monolith.md)
- **ADR-002:** [002-database-choice.md](./adr/002-database-choice.md)
- **ADR-003:** [003-job-lifecycle.md](./adr/003-job-lifecycle.md)
- **ADR-004:** [004-worker-graceful-shutdown.md](./adr/004-worker-graceful-shutdown.md)
- **ADR-005:** [005-outbound-http-ssrf.md](./adr/005-outbound-http-ssrf.md)
- **ADR-006:** [006-http-step-secrets.md](./adr/006-http-step-secrets.md)
- **ADR-007:** [007-retry-policy.md](./adr/007-retry-policy.md)
- **ADR-008:** [008-transactional-outbox-events.md](./adr/008-transactional-outbox-events.md)

---

## 2. Phong cách kiến trúc & Entrypoints

Hệ thống áp dụng **Modular Monolith** (1 codebase, 1 PostgreSQL database) và hiện có **2 tiến trình (entrypoints)** chạy độc lập:

| Entrypoint | Vai trò | Số lượng instance (V1) |
|---|---|---|
| `src/entrypoints/api.ts` | Phục vụ HTTP API (Fastify): xác thực, CRUD Workflow, kích hoạt chạy thủ công, xem lịch sử, quản lý secret; chạy dispatcher outbox | 1 (có thể tăng sau) |
| `src/entrypoints/worker.ts` | Vòng lặp chủ động lấy job `PENDING` từ PostgreSQL (`FOR UPDATE SKIP LOCKED`), thực thi từng step và cập nhật trạng thái | 1..N (kiểm soát concurrency) |
| `src/entrypoints/scheduler.ts` | **Chưa triển khai (Phase 4C):** quét lịch đến hạn (`next_run_at <= now()`) và tạo Execution, chạy đúng 1 instance + lock | — |

---

## 3. Phân chia Module, Dữ liệu sở hữu và Kiến trúc nội bộ

Mỗi bảng trong PostgreSQL chỉ thuộc quyền sở hữu (đọc/ghi trực tiếp) của **đúng một module**. Module khác muốn lấy dữ liệu phải gọi qua public interface (trả về DTO).

| Module | Trách nhiệm chính | Bảng DB sở hữu | Kiến trúc bên trong |
|---|---|---|---|
| **Auth** | Đăng ký, đăng nhập, cấp & xác thực JWT, kiểm tra quyền sở hữu tài nguyên | `users` | Layered |
| **Workflow** | Tạo, sửa, xóa Workflow và định nghĩa các bước (`HTTP Request`, `Condition`, `Delay`) | `workflows`, `workflow_steps` | Layered |
| **Schedule** | Sở hữu bảng lịch chạy định kỳ (cron/interval); hiện chỉ tắt lịch khi workflow bị xóa, **chưa có vòng quét lịch** | `schedules` | Layered |
| **Execution** | Trái tim hệ thống: state machine, chạy từng bước, xử lý rẽ nhánh, retry policy, lưu lịch sử & log | `executions`, `execution_steps`, `execution_logs` | **Clean Architecture** |
| **Secret** | Lưu secret mã hóa AES-256-GCM và resolve `${secret:<name>}` cho header bước HTTP | `secrets` | Layered |
| **Notification** | *(Kế hoạch, chưa có code)* Lắng nghe sự kiện hoàn tất/thất bại và gửi cảnh báo | — | — |
| **Shared** | Hạ tầng kỹ thuật thuần túy: Prisma client, Logger, Error base classes, Config, Event Bus, Transactional Outbox (`event_outbox`) | `event_outbox` (hạ tầng) | Hạ tầng dùng chung |

---

## 4. Các quy tắc kiến trúc bắt buộc

1. **Không import nội bộ chéo module:** Mỗi module chỉ mở một điểm vào công khai (`index.ts`). Enforce tự động bằng oxlint (`no-restricted-imports`).
2. **Không query chéo bảng:** Ví dụ `Execution` không được gọi `prisma.workflowStep.findMany(...)`; phải gọi `workflowService.getDefinition(workflowId)`.
3. **Không có phụ thuộc vòng (No circular dependency):** Dùng Event (`workflow.deleted`) để cắt vòng giữa `Workflow` và `Execution`.
4. **Business rule nằm ở Domain/Service, không nằm ở Route:** Vì có nhiều entrypoint (`API`, `Scheduler`, `Worker`), quy tắc như *"không retry Execution đã SUCCEEDED"* phải nằm ở domain của `Execution` để mọi đường gọi đều được bảo vệ.
5. **Chỉ giữ `Shared` cho hạ tầng:** Tuyệt đối không đẩy helper hay enum nghiệp vụ vào `Shared`.

---

## 5. Cấu trúc thư mục dự kiến

```text
src/
├── entrypoints/
│   ├── api.ts
│   ├── worker.ts
│   └── (scheduler.ts — kế hoạch Phase 4C)
├── modules/
│   ├── auth/
│   ├── workflow/
│   ├── schedule/
│   ├── secret/
│   └── execution/
│       ├── domain/          # TS thuần, không import Prisma/Fastify
│       ├── application/     # Use cases + Ports (interfaces)
│       ├── infrastructure/  # Prisma repo, Postgres queue, HTTP client
│       ├── http/            # Fastify routes + Zod schemas
│       └── index.ts         # Public interface của module
└── shared/
    ├── db/
    ├── logger/
    ├── errors/
    ├── config/
    └── events/              # Event Bus + Transactional Outbox
```

---

## 6. Lộ trình tiến hóa kiến trúc (V1 → V2)

- **V1 (Hiện tại):** PostgreSQL vừa lưu dữ liệu vừa làm job queue (`SKIP LOCKED`) → không có dual write, vận hành tối giản. Event xuyên tiến trình dùng **Transactional Outbox** ([ADR-008](./adr/008-transactional-outbox-events.md)).
- **V2 (Khi đạt Revisit Trigger của ADR-002):** Bổ sung **Redis + BullMQ** làm job queue song song với PostgreSQL; tiếp tục dùng Outbox + Reconciler để chống dual write và phát hiện execution bị kẹt.
- **Tương lai (Khi đạt Revisit Trigger của ADR-001):** Tách dần từng module có nhu cầu scale/cô lập lỗi khác biệt (như `Execution` hoặc `Notification`) thành service riêng theo **Strangler Fig Pattern**.
