# Personal Workflow & Job Automation Platform

## System Design & Project Learning Roadmap

> **Mục tiêu:** Học System Design từ nền tảng đến Production bằng cách
> tự thiết kế và xây dựng một nền tảng tự động hóa Workflow và Job cá
> nhân.
>
> **Cách học:** Học một khái niệm → xác định vấn đề nó giải quyết →
> thiết kế phương án → triển khai → kiểm chứng bằng test và tình huống
> lỗi.
>
> **Đối tượng:** Một developer tự thực hiện dự án, có thể sử dụng AI
> Coding Agent để hỗ trợ code nhưng tự chịu trách nhiệm về kiến trúc và
> quyết định kỹ thuật.

------------------------------------------------------------------------

# 1. Tổng quan dự án

## 1.1. Ý tưởng

Xây dựng một nền tảng cho phép người dùng tạo, lên lịch, thực thi và
theo dõi các quy trình công việc tự động.

Sản phẩm có một số ý tưởng tương tự n8n, nhưng **không đặt mục tiêu xây
dựng bản sao đầy đủ của n8n**. Phạm vi ban đầu chỉ tập trung vào một
Workflow Engine nhỏ, dễ hiểu và có thể mở rộng dần.

Ví dụ sử dụng:

-   Kiểm tra website mỗi ngày.
-   Gọi một API theo lịch.
-   Kiểm tra dữ liệu và rẽ nhánh theo điều kiện.
-   Gửi thông báo khi một công việc thất bại.
-   Chạy chuỗi tác vụ phụ thuộc nhau.
-   Theo dõi lịch sử và kết quả thực thi.

## 1.2. Luồng ví dụ

Một Workflow kiểm tra website:

``` text
Scheduler
    |
    v
HTTP Request
    |
    v
Check HTTP Status
    |
    +---- 200 ----> Save Result ----> Completed
    |
    +---- Error --> Retry
                      |
                      +---- Success --> Save Result
                      |
                      +---- Exhausted --> Send Alert --> Failed
```

Người dùng có thể:

1.  Tạo Workflow.
2.  Thêm các bước thực thi.
3.  Chọn chạy thủ công hoặc theo lịch.
4.  Hệ thống tạo một Execution.
5.  Các bước được thực thi theo thứ tự và điều kiện.
6.  Người dùng theo dõi trạng thái.
7.  Nếu thất bại, hệ thống áp dụng chính sách Retry.
8.  Lịch sử được lưu để tra cứu.

## 1.3. Phạm vi theo phiên bản

  -----------------------------------------------------------------------
  Phiên bản               Phạm vi                 Mục tiêu học tập
  ----------------------- ----------------------- -----------------------
  V1 - Core               Workflow, Node,         Architecture, Database,
                          Execution, History      API

  V2 - Automation         Scheduler, Queue,       Workflow Engine,
                          Worker, Retry           Distributed Systems

  V3 - Production         Security, Monitoring,   Reliability,
                          Backup, Scaling         Infrastructure,
                                                  Operations
  -----------------------------------------------------------------------

**Không làm ngay:** Visual drag-and-drop editor, plugin marketplace,
hàng trăm loại Node, Kubernetes, Microservices, Kafka hoặc hệ thống
multi-region.

------------------------------------------------------------------------

# 2. Nguyên tắc học và phát triển

## 2.1. Không bắt đầu bằng công nghệ

Không nên bắt đầu bằng câu hỏi "Có nên dùng Redis hay RabbitMQ?".

Hãy bắt đầu bằng:

1.  Vấn đề nào đang cần giải quyết?
2.  Yêu cầu chức năng là gì?
3.  Có giới hạn nào về thời gian, dữ liệu, chi phí và tài nguyên?
4.  Có những phương án thiết kế nào?
5.  Ưu và nhược điểm của từng phương án?
6.  Chọn phương án nào và vì sao?
7.  Làm sao kiểm chứng phương án đó?

Ví dụ:

-   Vấn đề: Một tác vụ cần chạy vào 8 giờ sáng.
-   Câu hỏi: Nếu ứng dụng tắt lúc 8 giờ thì sao?
-   Yêu cầu: Tác vụ đến hạn phải được phát hiện sau khi ứng dụng khởi
    động lại.
-   Thiết kế: Lưu lịch chạy trong Database, Scheduler truy vấn các lịch
    đến hạn.
-   Kiểm chứng: Dừng ứng dụng trước giờ chạy, khởi động lại sau giờ chạy
    và kiểm tra việc xử lý tác vụ quá hạn.

## 2.2. Vai trò của AI Coding Agent

Có thể sử dụng AI để:

-   Giải thích tài liệu và thuật ngữ.
-   Đưa ra nhiều phương án thiết kế.
-   Review ERD, API và Architecture Diagram.
-   Sinh code từ thiết kế đã được duyệt.
-   Viết test và tạo kịch bản lỗi.
-   Review security và performance.

Không nên để AI tự quyết định toàn bộ kiến trúc rồi chỉ kiểm tra xem
code có chạy hay không.

**Nguyên tắc:** Developer sở hữu Requirement, Architecture, Trade-off và
Acceptance Criteria. AI hỗ trợ nghiên cứu, triển khai và kiểm chứng.

------------------------------------------------------------------------

# 3. Tech Stack định hướng

Dùng stack quen thuộc để tập trung vào System Design thay vì học quá
nhiều công nghệ mới.

  Thành phần     Công nghệ đề xuất                Vai trò
  -------------- -------------------------------- ------------------------------
  Frontend       React + Vite                     Dashboard quản lý Workflow
  Backend        Node.js + Fastify + TypeScript   API và Business Logic
  Database       PostgreSQL                       Lưu dữ liệu bền vững
  ORM            Prisma                           Schema và Database Migration
  Queue          BullMQ + Redis                   Phân phối Job
  Realtime       SSE                              Cập nhật Execution
  Validation     Zod                              Validate dữ liệu
  Testing        Vitest + Playwright              Unit, Integration, E2E
  Load testing   k6                               Kiểm tra tải
  Container      Docker Compose                   Chạy các thành phần
  CI/CD          GitHub Actions                   Build, Test, Deploy
  Monitoring     Prometheus + Grafana             Metrics và Dashboard

## 3.1. Thứ tự đưa công nghệ vào

-   Ban đầu: Fastify + PostgreSQL.
-   Tiếp theo: Worker chạy độc lập, vẫn có thể dùng PostgreSQL để quản
    lý tác vụ.
-   Sau khi hiểu Queue: Thêm Redis + BullMQ.
-   Khi cần cập nhật giao diện: Thêm SSE.
-   Khi cần theo dõi Production: Thêm Prometheus + Grafana.

Không cần đưa toàn bộ công nghệ vào ngay từ đầu.

------------------------------------------------------------------------

# 4. Roadmap tổng thể

Lộ trình tham khảo: 12 tuần, dành khoảng 30--60 phút mỗi ngày. Thời gian
có thể điều chỉnh tùy mức độ nghiên cứu và kinh nghiệm.

  ------------------------------------------------------------------------
  Phase                        Thời gian Nội dung         Kết quả
  ---------------- --------------------- ---------------- ----------------
  0                    Trước khi bắt đầu Hiểu bài toán và Project Brief
                                         phạm vi          

  1                            Tuần 1--2 Architecture     Architecture
                                         Fundamentals     Design

  2                            Tuần 3--4 Database và API  ERD, Schema, API
                                         Design           Contract

  3                            Tuần 5--6 Core Workflow    V1 chạy được
                                         Application      

  4                            Tuần 7--8 Workflow Engine  V2 có Queue,
                                         và Job           Worker
                                         Processing       

  5                           Tuần 9--10 Reliability và   Xử lý lỗi, bảo
                                         Security         vệ dữ liệu

  6                          Tuần 11--12 Production và    Deploy,
                                         Observability    Monitoring,
                                                          Backup
  ------------------------------------------------------------------------

------------------------------------------------------------------------

# 5. Phase 0 --- Hiểu bài toán và xác định phạm vi

## Mục tiêu

Biết rõ mình đang xây dựng sản phẩm gì trước khi thiết kế kiến trúc.

## Keywords

-   Functional Requirements
-   Non-functional Requirements
-   User Stories
-   Use Cases
-   Constraints
-   Acceptance Criteria
-   MVP
-   Scope Management

## Việc cần làm

### Bước 1: Xác định người dùng

Phiên bản đầu tiên chỉ có một loại người dùng chính: người sở hữu tài
khoản và tạo Workflow của họ.

Có thể mở rộng Workspace và nhiều thành viên sau này.

### Bước 2: Xác định Functional Requirements

Phiên bản đầu tiên cần:

-   Tạo, sửa, xóa Workflow.
-   Định nghĩa các bước trong Workflow.
-   Chạy Workflow thủ công.
-   Theo dõi trạng thái Execution.
-   Xem lịch sử thực thi.
-   Retry một Execution thất bại.

### Bước 3: Xác định Non-functional Requirements

Các yêu cầu ban đầu:

-   Dữ liệu không mất khi ứng dụng restart.
-   Execution có thể truy vết.
-   Một Execution có trạng thái rõ ràng.
-   Lỗi của một Workflow không làm sập toàn bộ ứng dụng.
-   Người dùng không thể truy cập dữ liệu không thuộc quyền của họ.
-   Có thể triển khai bằng tài nguyên máy chủ nhỏ.

### Deliverables

Tạo các file:

``` text
docs/
├── project-brief.md
├── requirements.md
├── use-cases.md
└── scope.md
```

### Tiêu chí hoàn thành

Bạn có thể giải thích trong 3--5 phút:

-   Sản phẩm giải quyết vấn đề gì?
-   Người dùng có thể làm gì?
-   Phiên bản đầu tiên có gì?
-   Phiên bản đầu tiên chưa làm gì?
-   Những yêu cầu phi chức năng quan trọng nhất là gì?

------------------------------------------------------------------------

# 6. Phase 1 --- Software Architecture Fundamentals

**Thời gian:** Tuần 1--2

## Mục tiêu

Hiểu cách chia hệ thống thành các thành phần và cách các thành phần phụ
thuộc, giao tiếp với nhau.

## Keywords cần học

  Keyword                        Nội dung cần hiểu
  ------------------------------ ----------------------------------------
  Monolithic Architecture        Một ứng dụng triển khai thống nhất
  Modular Monolith               Một ứng dụng nhưng chia module rõ ràng
  Microservices                  Các service độc lập
  Layered Architecture           Phân chia các tầng
  Clean Architecture             Quy tắc phụ thuộc
  Domain-Driven Design           Mô hình hóa nghiệp vụ
  C4 Model                       Context, Container, Component, Code
  Architecture Decision Record   Ghi lại quyết định kiến trúc
  Coupling & Cohesion            Mức độ phụ thuộc và tính gắn kết

## Thứ tự nghiên cứu

1.  Monolith là gì?
2.  Modular Monolith khác Monolith đơn giản thế nào?
3.  Vì sao không nên vội dùng Microservices?
4.  Layered Architecture giải quyết vấn đề gì?
5.  C4 Model dùng để mô tả kiến trúc ra sao?
6.  ADR dùng khi nào?

## Bài tập thiết kế

Đề xuất các module ban đầu:

``` text
Application
├── Auth
├── Workflow
├── Execution
├── Schedule
├── Notification
└── Shared
    ├── Database
    ├── Logger
    └── Error Handling
```

Tự trả lời:

-   Module Workflow có nên gọi trực tiếp Database không?
-   Module Execution có phụ thuộc vào Workflow không?
-   Scheduler nên nằm trong API Server hay chạy thành tiến trình riêng?
-   Khi nào cần tách Worker?
-   Có nên tách Notification thành một service riêng không?

## Deliverables

``` text
docs/
├── system-context.md
├── container-diagram.md
├── component-diagram.md
├── architecture.md
└── adr/
    ├── 001-modular-monolith.md
    └── 002-database-choice.md
```

## Tiêu chí hoàn thành

-   Vẽ được System Context Diagram.
-   Vẽ được Container Diagram.
-   Mô tả được các module và trách nhiệm.
-   Giải thích được tại sao chọn Modular Monolith.
-   Nêu được điều kiện khiến mình cần thay đổi kiến trúc.

------------------------------------------------------------------------

# 7. Phase 2 --- Database Design & API Design

**Thời gian:** Tuần 3--4

## Mục tiêu

Thiết kế được dữ liệu, quan hệ giữa các bảng và hợp đồng giao tiếp của
hệ thống.

## A. Database Design

### Keywords

-   ERD
-   Entity
-   Relationship
-   Normalization
-   Primary Key
-   Foreign Key
-   Indexing
-   Composite Index
-   Transaction
-   ACID
-   Isolation Level
-   MVCC
-   Optimistic Locking
-   Database Migration
-   Connection Pool

### Các bảng ban đầu

  Table             Trách nhiệm
  ----------------- -----------------------
  users             Người dùng
  workflows         Định nghĩa Workflow
  workflow_steps    Các bước của Workflow
  executions        Mỗi lần chạy Workflow
  execution_steps   Kết quả từng bước
  execution_logs    Nhật ký thực thi
  schedules         Lịch chạy

Có thể bổ sung Workspace và các bảng liên quan khi bắt đầu làm
Multi-tenancy.

### Bài tập

-   Một Workflow có nhiều Step, mô hình hóa thế nào?
-   Một Workflow có nhiều Execution, quan hệ ra sao?
-   Execution có cần lưu bản chụp Workflow Definition tại thời điểm chạy
    không?
-   Nếu Workflow bị sửa trong khi đang chạy thì Execution hiện tại dùng
    phiên bản nào?
-   Index nào phù hợp khi truy vấn Execution theo Workflow và thời gian?
-   Làm sao tránh cập nhật trạng thái đồng thời?

### Deliverables

``` text
docs/
├── database/
│   ├── erd.md
│   ├── schema.md
│   ├── indexing-strategy.md
│   └── migration-strategy.md
```

## B. API Design

### Keywords

-   REST API
-   HTTP Methods
-   HTTP Status Codes
-   API Contract
-   OpenAPI
-   Request Validation
-   Pagination
-   Filtering
-   Sorting
-   API Versioning
-   Idempotency Key

### API ban đầu

``` text
POST   /workflows
GET    /workflows
GET    /workflows/:id
PUT    /workflows/:id
DELETE /workflows/:id

POST   /workflows/:id/executions
GET    /executions/:id
GET    /executions/:id/logs
POST   /executions/:id/retry
```

### Bài tập

-   API tạo Execution có cần trả về kết quả thực thi ngay không?
-   Nếu Job chạy lâu, API nên trả về gì?
-   Làm sao phân trang Execution History?
-   Nếu client gửi cùng request hai lần thì xử lý thế nào?
-   Nên phân biệt lỗi Validation, Business và Infrastructure ra sao?

### Deliverables

-   OpenAPI Specification.
-   Request/Response Examples.
-   Error Response Convention.
-   API Versioning Decision.

## Tiêu chí hoàn thành

Bạn có thể giải thích cấu trúc dữ liệu và hợp đồng API mà không cần nhìn
vào code.

------------------------------------------------------------------------

# 8. Phase 3 --- Core Workflow Application

**Thời gian:** Tuần 5--6

## Mục tiêu

Xây dựng phiên bản đầu tiên có thể tạo và thực thi Workflow.

## Keywords

-   Modular Monolith
-   Business Logic
-   Domain Model
-   Workflow Definition
-   Node
-   Execution
-   Execution History
-   State Management
-   Validation
-   Unit Testing
-   Integration Testing

## Phạm vi thực hiện

Chỉ hỗ trợ 3 loại Node:

1.  HTTP Request.
2.  Condition.
3.  Delay.

Chưa cần drag-and-drop editor. Có thể định nghĩa Workflow bằng JSON.

Ví dụ:

``` json
{
  "name": "Check Website",
  "steps": [
    {
      "id": "request",
      "type": "http",
      "config": {
        "url": "https://example.com",
        "method": "GET"
      }
    },
    {
      "id": "check",
      "type": "condition",
      "config": {
        "field": "statusCode",
        "operator": "equals",
        "value": 200
      }
    }
  ]
}
```

## Execution State

Các trạng thái cơ bản:

``` text
PENDING
   |
   v
RUNNING
   |
   +----> COMPLETED
   |
   +----> FAILED
   |
   +----> CANCELLED
```

## Bài tập

-   Làm sao validate một Workflow Definition?
-   Node nào được chạy trước?
-   Kết quả của Node trước được truyền cho Node sau thế nào?
-   Execution lưu dữ liệu ở thời điểm nào?
-   Nếu Node lỗi, trạng thái Execution thay đổi thế nào?

## Deliverables

-   Backend API.
-   Frontend Dashboard.
-   Workflow CRUD.
-   Manual Execution.
-   Execution History.
-   Unit và Integration Tests.

## Tiêu chí hoàn thành

Có thể tạo Workflow, chạy thủ công, xem trạng thái và xem kết quả từng
bước.

------------------------------------------------------------------------

# 9. Phase 4 --- Workflow Engine & Distributed Job Processing

**Thời gian:** Tuần 7--8

Đây là giai đoạn có nhiều kiến thức System Design quan trọng nhất.

## A. Workflow Engine

### Keywords

-   Workflow Engine
-   Workflow Parser
-   DAG (Directed Acyclic Graph)
-   Node-based Execution
-   Task Dependency
-   State Machine
-   Execution Context
-   Conditional Branching
-   Workflow Versioning
-   Resume Execution

### Cần hiểu

-   Workflow được biểu diễn thành dữ liệu như thế nào?
-   DAG khác danh sách các bước tuần tự thế nào?
-   Làm sao tìm Node đủ điều kiện để chạy?
-   Làm sao xử lý các Node phụ thuộc nhau?
-   Làm sao lưu trạng thái để Resume?
-   Làm sao đảm bảo Execution không bị ảnh hưởng khi Workflow Definition
    thay đổi?

## B. Job Processing

### Keywords

-   Job Queue
-   Producer
-   Consumer
-   Worker
-   Worker Pool
-   Message Broker
-   Redis
-   BullMQ
-   RabbitMQ
-   Job Lifecycle
-   Concurrency Control

### Kiến trúc mục tiêu

``` text
                API Server
                    |
                    v
               PostgreSQL
                    |
                    v
                 Scheduler
                    |
                    v
                Redis Queue
                    |
              +-----+-----+
              |           |
              v           v
           Worker 1    Worker 2
              |           |
              +-----+-----+
                    |
                    v
                PostgreSQL
```

### Bài tập

-   API tạo Job và Queue có trách nhiệm gì?
-   Worker lấy Job từ Queue như thế nào?
-   Làm sao giới hạn số Job chạy đồng thời?
-   Nếu Worker chết giữa lúc chạy thì sao?
-   Làm sao dừng Worker mà không làm mất công việc?
-   Làm sao khôi phục các Job bị mắc kẹt?

## C. Scheduling

### Keywords

-   Job Scheduler
-   Cron Expression
-   Recurring Jobs
-   Delayed Jobs
-   Timezone Handling
-   Missed Schedule
-   Scheduler Lock

### Bài tập

-   Lịch chạy 8 giờ sáng được lưu thế nào?
-   Server restart thì lịch có còn không?
-   Hai Scheduler cùng chạy thì sao?
-   Nếu server tắt lúc đến giờ chạy thì xử lý thế nào?
-   Timezone và Daylight Saving Time có thể ảnh hưởng ra sao?

## Deliverables

-   Worker Process.
-   Redis Queue.
-   Scheduler.
-   Job State Management.
-   Retry cơ bản.
-   Execution cập nhật theo thời gian thực.

## Tiêu chí hoàn thành

-   API không phải chờ Job hoàn thành.
-   Worker xử lý Job độc lập.
-   Có thể chạy nhiều Worker.
-   Job và Execution được theo dõi.
-   Server restart không làm mất các lịch đã lưu.

------------------------------------------------------------------------

# 10. Phase 5 --- Reliability & Security

**Thời gian:** Tuần 9--10

## A. Reliability

### Keywords

-   Idempotency
-   At-most-once Delivery
-   At-least-once Delivery
-   Exactly-once Semantics
-   Retry
-   Exponential Backoff
-   Timeout
-   Dead Letter Queue
-   Transactional Outbox
-   Distributed Lock
-   Race Condition
-   Failure Recovery
-   Graceful Shutdown
-   Circuit Breaker

### Những tình huống phải mô phỏng

  -----------------------------------------------------------------------
  Tình huống                          Câu hỏi cần giải quyết
  ----------------------------------- -----------------------------------
  Worker bị kill                      Job có được xử lý lại không?

  Worker xử lý xong nhưng chưa cập    Làm sao tránh tác dụng phụ lặp?
  nhật DB                             

  Redis mất kết nối                   API và Scheduler phản ứng thế nào?

  DB mất kết nối                      Worker có tiếp tục chạy không?

  Hai Worker nhận cùng Job            Làm sao tránh xử lý trùng?

  Job chạy quá lâu                    Khi nào Timeout?

  Retry liên tục                      Làm sao tránh tạo tải lớn hơn?

  Scheduler chạy hai bản              Làm sao tránh tạo Execution trùng?
  -----------------------------------------------------------------------

### Bài tập

Thực hiện Failure Injection:

1.  Kill Worker khi Job đang chạy.
2.  Ngắt Redis.
3.  Ngắt Database.
4.  Restart toàn bộ ứng dụng.
5.  Tạo nhiều request đồng thời.
6.  Cố ý làm một Job thất bại liên tục.

Ghi lại kết quả và cách hệ thống phục hồi.

## B. Security

### Keywords

-   Authentication
-   Authorization
-   RBAC
-   Multi-tenancy
-   Tenant Isolation
-   Secrets Management
-   Audit Logging
-   Rate Limiting
-   SSRF
-   Input Validation

### Điểm đặc biệt của dự án

Vì người dùng có thể cấu hình HTTP Request, hệ thống có nguy cơ SSRF
(Server-Side Request Forgery).

Cần nghiên cứu:

-   Chặn truy cập localhost và private IP.
-   Chặn truy cập metadata endpoint của Cloud Provider.
-   Kiểm tra redirect.
-   Giới hạn thời gian và kích thước response.
-   Quản lý credentials và secrets an toàn.
-   Không ghi secrets vào log.

### Deliverables

-   Failure Test Report.
-   Retry Policy.
-   Idempotency Strategy.
-   Security Checklist.
-   Authorization Tests.
-   SSRF Protection Design.

## Tiêu chí hoàn thành

Bạn có thể chứng minh hệ thống xử lý được các lỗi phổ biến thay vì chỉ
hoạt động trong điều kiện lý tưởng.

------------------------------------------------------------------------

# 11. Phase 6 --- Production, Infrastructure & Observability

**Thời gian:** Tuần 11--12

## A. Infrastructure

### Keywords

-   Docker
-   Docker Compose
-   Container Networking
-   Reverse Proxy
-   Nginx
-   Caddy
-   TLS
-   CI/CD
-   GitHub Actions
-   Deployment
-   Environment Variables
-   Secrets
-   Health Check
-   Blue-Green Deployment
-   Rolling Deployment
-   Backup & Restore
-   Infrastructure as Code

### Việc cần làm

-   Containerize API, Worker và Scheduler.
-   Chạy PostgreSQL và Redis.
-   Thiết lập Reverse Proxy và HTTPS.
-   Tạo CI Pipeline.
-   Tự động chạy test trước khi deploy.
-   Tạo Health Check.
-   Backup Database.
-   Thực hiện Restore thử nghiệm.

## B. Observability

### Keywords

-   Structured Logging
-   Metrics
-   Distributed Tracing
-   OpenTelemetry
-   Prometheus
-   Grafana
-   Alerting
-   Correlation ID
-   Health Check
-   SLI
-   SLO
-   Error Budget

### Metrics cần theo dõi

  Metric               Ý nghĩa
  -------------------- ----------------------------
  Request Latency      Thời gian phản hồi API
  Error Rate           Tỷ lệ lỗi
  Queue Depth          Số Job đang chờ
  Job Execution Time   Thời gian chạy Job
  Job Failure Rate     Tỷ lệ Job thất bại
  Worker Utilization   Mức độ sử dụng Worker
  DB Connections       Số kết nối Database
  Scheduler Lag        Độ trễ so với lịch dự kiến

## C. Performance

### Keywords

-   Load Testing
-   Stress Testing
-   Throughput
-   Latency
-   Bottleneck
-   Connection Pooling
-   Query Optimization
-   Horizontal Scaling
-   Vertical Scaling
-   Load Balancing
-   Database Replication
-   Caching
-   Sharding

### Bài tập

-   Tạo nhiều Workflow.
-   Tạo nhiều Execution đồng thời.
-   Tăng số lượng Worker.
-   Theo dõi Queue Depth.
-   Đo API Latency.
-   Xác định Database hay Worker là bottleneck.
-   So sánh trước và sau khi tối ưu.

Không đặt ra các con số hiệu năng tùy ý. Hãy xác định mục tiêu tải dựa
trên yêu cầu của sản phẩm, tài nguyên máy chủ và kết quả đo thực tế.

## Deliverables

-   Production Docker Compose.
-   CI/CD Pipeline.
-   Monitoring Dashboard.
-   Alert Rules.
-   Backup & Restore Procedure.
-   Load Test Report.
-   Deployment Documentation.

## Tiêu chí hoàn thành

Hệ thống được deploy, có monitoring, có backup, có thể khôi phục và có
số liệu chứng minh hiệu năng.

------------------------------------------------------------------------

# 12. Bộ câu hỏi System Design xuyên suốt dự án

Đây là những câu hỏi nên liên tục tự đặt ra khi nghiên cứu.

## Architecture

-   Vì sao chọn Modular Monolith?
-   Module nào sở hữu dữ liệu nào?
-   Khi nào cần tách Worker?
-   Khi nào cần Microservices?

## Database

-   Nguồn dữ liệu chính (Source of Truth) là gì?
-   Khi nào cần Transaction?
-   Index nào thực sự cần thiết?
-   Làm sao quản lý dữ liệu lịch sử lớn?

## Workflow Engine

-   Workflow được lưu và phiên bản hóa thế nào?
-   Làm sao quản lý Dependency?
-   Làm sao Resume Execution?
-   Làm sao kiểm soát Node chạy đồng thời?

## Distributed Systems

-   Nếu Message bị gửi hai lần thì sao?
-   Nếu Worker chết thì sao?
-   Nếu DB và Queue không đồng bộ thì sao?
-   Làm sao tránh mất Job?

## Reliability

-   Failure được phát hiện bằng cách nào?
-   Retry bao nhiêu lần?
-   Khi nào chuyển Job sang Dead Letter Queue?
-   Làm sao phục hồi sau sự cố?

## Security

-   Ai có quyền thực thi Workflow?
-   Làm sao cách ly dữ liệu?
-   Làm sao bảo vệ Secrets?
-   Làm sao ngăn SSRF?

## Production

-   Làm sao biết hệ thống đang gặp vấn đề?
-   Làm sao xác định bottleneck?
-   Làm sao backup và restore?
-   Làm sao deploy mà hạn chế downtime?

------------------------------------------------------------------------

# 13. Cách tổ chức tài liệu dự án

Nên quản lý tài liệu riêng biệt với source code:

``` text
project/
├── apps/
│   ├── web/
│   └── api/
├── workers/
│   ├── execution-worker/
│   └── scheduler/
├── packages/
│   └── shared/
├── infra/
│   ├── docker/
│   └── monitoring/
├── docs/
│   ├── 00-project-brief.md
│   ├── 01-requirements.md
│   ├── 02-system-design/
│   │   ├── context.md
│   │   ├── architecture.md
│   │   ├── database.md
│   │   ├── api.md
│   │   ├── workflow-engine.md
│   │   ├── job-processing.md
│   │   ├── reliability.md
│   │   ├── security.md
│   │   └── scalability.md
│   ├── 03-adr/
│   ├── 04-test-reports/
│   ├── 05-deployment/
│   └── 06-operations/
└── README.md
```

Cấu trúc có thể thay đổi khi hiểu rõ kiến trúc hơn. Không cần tạo sẵn
tất cả file rỗng ngay ngày đầu.

------------------------------------------------------------------------

# 14. Tài liệu và nguồn học đề xuất

Ưu tiên tài liệu chính thức và tài liệu nền tảng.

  ----------------------------------------------------------------------------------------------------
  Chủ đề                              Nguồn
  ----------------------------------- ----------------------------------------------------------------
  System Design                       [System Design
                                      Primer](https://github.com/donnemartin/system-design-primer)

  Architecture                        [C4 Model](https://c4model.com/)

  Software Architecture               [Microsoft Architecture
                                      Center](https://learn.microsoft.com/en-us/azure/architecture/)

  Database                            [PostgreSQL Documentation](https://www.postgresql.org/docs/)

  Redis                               [Redis Documentation](https://redis.io/docs/latest/)

  Queue                               [BullMQ Documentation](https://docs.bullmq.io/)

  RabbitMQ                            [RabbitMQ Tutorials](https://www.rabbitmq.com/tutorials)

  Workflow Reference                  [n8n Documentation](https://docs.n8n.io/)

  Workflow Source Code                [n8n GitHub](https://github.com/n8n-io/n8n)

  Docker                              [Docker Documentation](https://docs.docker.com/)

  Observability                       [OpenTelemetry Documentation](https://opentelemetry.io/docs/)

  Metrics                             [Prometheus Documentation](https://prometheus.io/docs/)

  Load Testing                        [k6 Documentation](https://grafana.com/docs/k6/latest/)

  Security                            [OWASP Cheat Sheet Series](https://cheatsheetseries.owasp.org/)
  ----------------------------------------------------------------------------------------------------

## Cách đọc tài liệu

Không cần đọc toàn bộ một tài liệu dài.

Với mỗi chủ đề:

1.  Đọc phần Overview.
2.  Hiểu Problem và Use Cases.
3.  Xem Architecture Diagram hoặc Example.
4.  Đọc phần Limitations và Failure Modes.
5.  Thử áp dụng vào dự án.
6.  Ghi lại điều đã học.

------------------------------------------------------------------------

# 15. Quy trình học cho từng chủ đề

Dùng chung quy trình này cho mọi keyword:

  Bước               Việc thực hiện
  ------------------ -------------------------------
  1\. Understand     Khái niệm này là gì?
  2\. Problem        Nó giải quyết vấn đề gì?
  3\. Alternatives   Có những cách khác không?
  4\. Trade-off      Ưu và nhược điểm?
  5\. Design         Áp dụng vào dự án thế nào?
  6\. Implement      Triển khai thử
  7\. Verify         Test và mô phỏng lỗi
  8\. Document       Ghi lại quyết định và kết quả

Mỗi Architecture Decision Record nên có:

``` text
# ADR: [Tên quyết định]

## Context
Vấn đề cần giải quyết.

## Options
Các phương án đã cân nhắc.

## Decision
Phương án được chọn.

## Trade-offs
Ưu điểm, nhược điểm và giới hạn.

## Consequences
Ảnh hưởng đến hệ thống.

## Verification
Cách kiểm chứng quyết định.
```

------------------------------------------------------------------------

# 16. Definition of Done --- Khi nào dự án được xem là hoàn thành?

## Sản phẩm

-   [ ] Tạo và quản lý Workflow.
-   [ ] Có các loại Node cơ bản.
-   [ ] Chạy Workflow thủ công.
-   [ ] Chạy Workflow theo lịch.
-   [ ] Có Queue và Worker.
-   [ ] Có Execution History.
-   [ ] Có Retry và Failure Handling.
-   [ ] Có Dashboard theo dõi.
-   [ ] Có Authentication và Authorization.

## System Design

-   [ ] Có Requirement Document.
-   [ ] Có C4 Architecture Diagrams.
-   [ ] Có ERD và Database Design.
-   [ ] Có API Contract.
-   [ ] Có ADR cho các quyết định quan trọng.
-   [ ] Có Reliability Strategy.
-   [ ] Có Security Design.
-   [ ] Có Scalability Analysis.

## Production

-   [ ] Có Docker Deployment.
-   [ ] Có CI/CD.
-   [ ] Có HTTPS.
-   [ ] Có Logging và Metrics.
-   [ ] Có Monitoring và Alerting.
-   [ ] Có Backup và Restore Test.
-   [ ] Có Load Test Report.
-   [ ] Có hướng dẫn vận hành và xử lý sự cố.

------------------------------------------------------------------------

# 17. Việc cần làm đầu tiên

**Đừng bắt đầu bằng việc cài Redis, RabbitMQ hay viết Worker.**

Hãy bắt đầu theo thứ tự:

1.  Viết Project Brief một trang.
2.  Viết Functional Requirements cho phiên bản đầu.
3.  Viết Non-functional Requirements.
4.  Vẽ System Context Diagram.
5.  Nghiên cứu Monolith và Modular Monolith.
6.  Đề xuất kiến trúc phiên bản đầu.
7.  Ghi lại quyết định bằng ADR.

Chỉ khi hoàn thành những bước này mới chuyển sang Database Design.

## Nguyên tắc cuối cùng

> Không đánh giá tiến độ bằng số lượng dòng code hoặc số lượng công nghệ
> đã sử dụng.
>
> Hãy đánh giá bằng khả năng giải thích vấn đề, đưa ra phương án, hiểu
> Trade-off và chứng minh thiết kế hoạt động qua kiểm thử.

**Kết quả mong muốn:** Sau dự án, bạn có thể tự nhận một Requirement,
phân tích nghiệp vụ, thiết kế kiến trúc, database, API, infrastructure,
xác định failure modes và đưa một hệ thống lên Production với khả năng
vận hành và quan sát được.
