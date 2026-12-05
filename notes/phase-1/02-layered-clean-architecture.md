# Phase 1 — Bài 2: Layered Architecture & Clean Architecture

Bài 1 = chia hệ thống **theo chiều ngang** (có những module nào).
Bài 2 = tổ chức code **theo chiều dọc** bên trong mỗi module.

---

## 1. Layered Architecture

```text
Presentation (Route)      → nhận HTTP, validate input (Zod), trả response
Application / Service     → nghiệp vụ
Data Access (Repository)  → đọc/ghi DB (Prisma)
Database
```

- Tầng trên chỉ gọi tầng ngay dưới nó.
- **Giải quyết được:** separation of concerns. Route không chứa nghiệp vụ, Service không biết gì về HTTP, nên Worker có thể gọi lại cùng Service mà không cần đi qua HTTP.
- **Điểm yếu:** sự phụ thuộc đi từ trên xuống, nên nghiệp vụ phụ thuộc vào DB. Khó đổi hạ tầng, khó test mà không có DB.

---

## 2. Clean Architecture

> **Dependency Rule:** phụ thuộc trong code chỉ được hướng **vào trong**, về phía nghiệp vụ.
> Domain/Application **không biết** đến DB, framework hay HTTP.

```text
Infrastructure (Fastify, Prisma, BullMQ, fetch)
  └─ Application (use cases + interface mà nó cần)
       └─ Domain (Workflow, Execution, các rule — TS thuần)
mũi tên phụ thuộc: ngoài → trong
```

### Dependency Inversion: ổ cắm và phích cắm
- **Application định nghĩa interface** cho thứ nó cần. Đây là cái "ổ cắm".
- **Infrastructure implement interface đó.** Đây là cái "phích cắm".
- Khi khởi động app, ta cắm implementation thật vào. Khi test, ta cắm bản giả (fake).

```ts
// application/ports.ts
interface WorkflowRepository { findById(id: string): Promise<Workflow | null>; save(wf: Workflow): Promise<void>; }
interface HttpClient        { request(req: HttpRequest): Promise<HttpResponse>; }

// application/run-workflow.ts
class RunWorkflowUseCase {
  constructor(private repo: WorkflowRepository, private http: HttpClient) {}
}

// infrastructure/
class PrismaWorkflowRepository implements WorkflowRepository { ... }
class UndiciHttpClient       implements HttpClient        { ... }

// test
class FakeHttpClient implements HttpClient {
  request() { return Promise.resolve({ status: 500 }); } // giả lập lỗi để test retry
}
```

**Lợi ích:** unit test nghiệp vụ không cần DB hay network; đổi hạ tầng (queue Postgres sang BullMQ, undici sang axios) không làm vỡ nghiệp vụ.
**Cái giá:** nhiều file hơn, nhiều interface hơn, nhiều bước chuyển đổi dữ liệu giữa các tầng.

---

## 3. Mức áp dụng vào dự án (tránh over-engineering)

| Module | Độ phức tạp nghiệp vụ | Mức áp dụng |
|---|---|---|
| Workflow (CRUD) | Thấp | Layered: route → service → Prisma (Service gọi Prisma trực tiếp là chấp nhận được) |
| **Execution / Engine** | **Cao** (state machine, retry, rẽ nhánh) | Clean: domain thuần + interface cho repo/queue/http |
| Auth | Trung bình, chủ yếu dùng thư viện | Layered |

```text
src/modules/execution/
├── domain/          # TS thuần, không import Prisma/Fastify
├── application/     # use cases + interfaces (ports)
├── infrastructure/  # Prisma repo, Pg queue, Undici http client
└── http/            # Fastify routes
```

---

## 4. Các điểm rút ra từ câu hỏi

### "Module có nên gọi trực tiếp Database không?"
Câu hỏi này thực chất gồm 3 quy tắc:
1. **Route không gọi DB.** Route phải đi qua Service.
2. **Module A không chạm vào bảng của module B.** Phải gọi qua interface công khai của B (Bài 1).
3. **Bên trong một module:**
   - Module CRUD đơn giản thì Service gọi Prisma trực tiếp là đủ, vì Prisma bản thân đã là một lớp data access.
   - Module nghiệp vụ phức tạp (Execution) thì dùng **repository interface** để domain độc lập với DB và test dễ.

> Thêm repository interface cho mọi module CRUD là over-engineering. Chỉ thêm ở nơi nó mang lại giá trị.

### Business rule phải nằm ở domain, không nằm ở route
Rule "Execution đã `SUCCEEDED` thì không được retry":
- Nếu đặt ở **route**, chỉ đường HTTP được bảo vệ.
- Các đường khác như **Worker auto-retry, Reconciler, Scheduler** gọi thẳng vào Service, nên bỏ qua rule, dẫn tới việc chạy lại Execution đã thành công (gửi email lần 2...).
- Cách đúng: đặt rule trong **domain** (`execution.retry()` ném lỗi nếu trạng thái không hợp lệ). **Mọi entrypoint** đều đi qua domain nên rule luôn được áp dụng.

> Có nhiều entrypoint (HTTP, Worker, Scheduler, CLI) mà rule chỉ nằm ở một entrypoint thì sẽ có bug.

Ghi chú bên lề: **retry cả workflow hay retry từ step lỗi** là một quyết định thiết kế riêng. Chạy lại toàn bộ **không mặc định là an toàn**, vì step 1 có thể không idempotent (ví dụ gửi email). Sẽ học ở Phase 4/5.

### Domain import Prisma
- Vi phạm **Dependency Rule**: domain phụ thuộc ra ngoài.
- Hậu quả cho test: muốn test logic chuyển trạng thái (vốn chỉ là `if/else`) thì phải dựng DB thật hoặc mock Prisma, nên test chậm, dễ vỡ, khó thiết lập.
- Domain thuần thì test chỉ là: đưa input vào, kiểm tra output, chạy mất vài mili giây.

| Loại test | Kiểm tra gì | Phụ thuộc |
|---|---|---|
| **Unit test** | Logic thuần (domain, use case với fake) | Không cần DB, network |
| **Integration test** | Phần kết nối với hạ tầng (Prisma repo với DB thật) | Cần DB thật (Docker) |

---

### Mẹo xếp code vào tầng nào

| Câu hỏi | Nếu "có" thì đặt ở |
|---|---|
| Code import SDK/thư viện bên ngoài, hoặc chạm vào network/DB/file/email? | **infrastructure** |
| Là interface mô tả "nghiệp vụ cần một khả năng gì đó"? | **application** (ports) |
| Là rule nghiệp vụ thuần, không cần I/O? | **domain** |

Ví dụ: `EmailSender` (interface) đặt ở application; `SendGridEmailSender` đặt ở infrastructure;
khi test dùng `FakeEmailSender` ghi lại các email "đã gửi" vào một mảng để assert.

---

## 5. Ghi nhớ nhanh

- [ ] Layered: chia trách nhiệm theo tầng; route không chứa nghiệp vụ.
- [ ] Clean: phụ thuộc hướng vào trong; domain không import framework/DB.
- [ ] Dependency Inversion: interface nằm ở application, implementation nằm ở infrastructure.
- [ ] Business rule nằm ở domain để mọi entrypoint đều tuân theo.
- [ ] Chỉ áp dụng Clean cho module có nghiệp vụ phức tạp (Execution); CRUD dùng Layered là đủ.

## Thuật ngữ

`Separation of concerns` · `Layered Architecture` · `Clean Architecture` · `Dependency Rule` · `Dependency Inversion` · `Port / Adapter` · `Repository` · `Use case` · `Entrypoint` · `Unit test vs Integration test`
