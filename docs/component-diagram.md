# Component Diagram (C4 — Level 3) — Modular Monolith (V1)

**Phạm vi:** Phóng to vào bên trong codebase **Workflow Automation System** (Modular Monolith) để thể hiện các module, trách nhiệm và hướng phụ thuộc giữa chúng.

> **Quy ước mũi tên:**
> - Nét liền (`-->`): Gọi trực tiếp qua **public interface** (trả về DTO) hoặc gọi thư viện hạ tầng.
> - Nét đứt (`-.->`): Giao tiếp bất đồng bộ qua **Event Bus** (giảm coupling, tránh phụ thuộc vòng).

```mermaid
flowchart TB
    subgraph ENTRY["Entrypoints (3 process dùng chung codebase)"]
        API["API Server<br/>[api.ts — Fastify]<br/>Nhận HTTP request từ Web App"]
        SCH_PROC["Scheduler Process<br/>[scheduler.ts — 1 instance]<br/>Vòng lặp quét lịch đến hạn"]
        WRK_PROC["Worker Process<br/>[worker.ts]<br/>Vòng lặp poll & chạy job"]
    end

    subgraph MODULES["Bounded Modules"]
        AUTH["Auth Module<br/>[Layered]<br/>Đăng ký, đăng nhập, xác thực JWT"]
        WF["Workflow Module<br/>[Layered]<br/>CRUD workflow & các bước (steps)"]
        SCH["Schedule Module<br/>[Layered]<br/>Quản lý lịch chạy & tìm lịch đến hạn"]
        EXEC["Execution Module<br/>[Clean Architecture]<br/>State machine, chạy step, retry, log"]
        NOTI["Notification Module<br/>[Layered]<br/>Gửi thông báo Email / Telegram"]
    end

    subgraph SHARED["Shared (Chỉ chứa hạ tầng kỹ thuật)"]
        BUS["Event Bus<br/>[In-process V1]<br/>Phát & lắng nghe sự kiện xuyên module"]
        INFRA["DB Client / Logger / Error Base<br/>[Prisma, Pino]<br/>Hạ tầng dùng chung, không chứa nghiệp vụ"]
    end

    DB[("PostgreSQL<br/>Dữ liệu nghiệp vụ + V1 job queue")]

    %% Entrypoints → Modules
    API -->|"Xác thực request"| AUTH
    API -->|"CRUD workflow"| WF
    API -->|"CRUD schedule"| SCH
    API -->|"Chạy thủ công, xem lịch sử, retry"| EXEC
    SCH_PROC -->|"Kích hoạt kiểm tra lịch đến hạn"| SCH
    WRK_PROC -->|"Poll & thực thi job PENDING"| EXEC

    %% Module-to-Module (Direct calls)
    SCH -->|"Gọi trực tiếp: start(workflowId, ...)"| EXEC
    EXEC -->|"Gọi trực tiếp: getDefinition(workflowId)"| WF

    %% Module-to-Module (Events)
    WF -.->|"Phát: workflow.deleted"| BUS
    EXEC -.->|"Phát: execution.failed / succeeded"| BUS
    BUS -.->|"Lắng nghe: hủy execution đang chạy"| EXEC
    BUS -.->|"Lắng nghe: gửi cảnh báo"| NOTI

    %% Infrastructure & DB
    AUTH --> INFRA
    WF --> INFRA
    SCH --> INFRA
    EXEC --> INFRA
    NOTI --> INFRA
    INFRA -->|"Đọc/ghi [SQL]"| DB
```

---

## Quy tắc giao tiếp giữa các Component

| Nguồn → Đích | Cơ chế | Lý do |
|---|---|---|
| `Schedule` → `Execution` | **Gọi trực tiếp** (`start()`) | Tạo Execution là **source of truth**, cần chắc chắn đã ghi vào DB; phụ thuộc 1 chiều |
| `Execution` → `Workflow` | **Gọi trực tiếp** (`getDefinition()`) | Cần định nghĩa các bước ngay để thực thi; trả về DTO, không lộ model DB |
| `Workflow` → `Execution` | **Event** (`workflow.deleted`) | Phá phụ thuộc vòng (`Workflow` không được import `Execution`) |
| `Execution` → `Notification` | **Event** (`execution.failed` / `succeeded`) | Phản ứng phụ xuyên module; `Execution` không cần biết gửi qua Email hay Telegram |
| Mọi module → `Shared` | **Gọi trực tiếp** | `Shared` chỉ chứa hạ tầng kỹ thuật (DB client, Logger, Error base, Event Bus), tuyệt đối không chứa logic nghiệp vụ |

## Ranh giới bên trong `Execution` (Clean Architecture)

```text
Execution Module
├── domain/          # Entity, State Machine (PENDING/RUNNING/SUCCEEDED/FAILED), Retry Policy (TS thuần)
├── application/     # Use cases (StartExecution, RunExecution, RetryExecution) + Ports (Repository, Queue, HttpClient)
├── infrastructure/  # PrismaExecutionRepository, PostgresJobQueue (SKIP LOCKED), UndiciHttpClient
└── http/            # Fastify routes (chỉ validate input bằng Zod & gọi Use Case)
```
