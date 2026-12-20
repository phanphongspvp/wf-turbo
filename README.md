# Personal Workflow & Job Automation Platform

Nền tảng tự động hóa Workflow và Job cá nhân được xây dựng theo lộ trình học **System Design từ nền tảng đến Production** ([xem roadmap đầy đủ](./docs/roadmap/personal-workflow-job-automation-system-design-roadmap.md) · [bản HTML tương tác](./docs/roadmap/system-design.html)).

---

## Tiến độ lộ trình

| Phase | Nội dung | Trạng thái | Đã có / còn thiếu |
|---|---|---|---|
| **Phase 1** | Software Architecture Fundamentals (C4, ADR, Modular Monolith) | ✅ Hoàn thành | [docs/architecture.md](./docs/architecture.md), [docs/adr/](./docs/adr/) |
| **Phase 2** | Database Design & API Design (ERD, Schema, Indexing, OpenAPI) | ✅ Hoàn thành | [docs/database/](./docs/database/), [docs/api/](./docs/api/) |
| **Phase 3** | Core Workflow Application (V1 — Auth, Workflow, Execution Engine) | ✅ Hoàn thành | Auth, Workflow CRUD, HTTP/Condition/Delay, async execution, lịch sử & log |
| **Phase 4** | Workflow Engine & Job Processing (Scheduler, Retry, Redis) | 🚧 Đang làm | ✅ Worker + Postgres queue `SKIP LOCKED`, lease/reaper, concurrency policy, retry có backoff, scheduler cron (croner + timezone/DST, advisory lock, misfire `SKIP`/`RUN_ONCE`, `SKIPPED`). ❌ Realtime update chưa có, chưa dùng Redis/BullMQ |
| **Phase 5** | Reliability & Security (Idempotency, Rate Limit, Encryption, SSRF) | 🚧 Đang làm | ✅ Idempotency-Key, transactional outbox, graceful shutdown, SSRF, secrets AES-256-GCM, rate limit. ❌ DLQ chuyên dụng (outbox bỏ qua event sau 10 lần lỗi), circuit breaker, Failure Test Report, audit log, RBAC |
| **Phase 6** | Production & Observability (CI/CD, Prometheus, Grafana, Backup) | 🚧 Mới bắt đầu | ✅ Dockerfile, CI GitHub Actions + image GHCR (tag `sha-<commit>` và `latest`), health check, structured log + requestId. ❌ Metrics/tracing, reverse proxy/TLS, backup & restore, load test |

---

## Kiến trúc tổng quan (V1)

- **Kiểu kiến trúc:** Modular Monolith ([ADR-001](./docs/adr/001-modular-monolith.md)), chia thành các bounded module (`auth`, `workflow`, `execution`, `schedule`, `secret`) và `shared` (chỉ chứa hạ tầng kỹ thuật). Module `notification` mới ở mức thiết kế, chưa có code.
- **Cơ sở dữ liệu & V1 Queue:** PostgreSQL duy nhất ([ADR-002](./docs/adr/002-database-choice.md)) — lưu dữ liệu nghiệp vụ (Hybrid SQL + `JSONB` + Zod validation) và kiêm luôn job queue bằng `SELECT ... FOR UPDATE SKIP LOCKED`.
- **Clean Architecture có chọn lọc:** Áp dụng Layered cho các module CRUD (`auth`, `workflow`, `schedule`, `secret`), và Clean Architecture cho trái tim `execution/` (`domain/` thuần TypeScript, không phụ thuộc Prisma/Fastify).
- **Kỷ luật ranh giới tự động:** Enforce bằng oxlint (`.oxlintrc.json`) để chặn import nội bộ chéo module.

### Tài liệu thiết kế & Ghi chú học tập
- **Sơ đồ C4:** [System Context](./docs/system-context.md) · [Container](./docs/container-diagram.md) · [Component](./docs/component-diagram.md)
- **Database:** [ERD](./docs/database/erd.md) · [Schema](./docs/database/schema.md) · [Indexing](./docs/database/indexing-strategy.md) · [Migration](./docs/database/migration-strategy.md)
- **API:** [OpenAPI](./docs/api/openapi.yaml) · [Examples](./docs/api/examples.md) · [Error Convention](./docs/api/error-convention.md) · [Versioning](./docs/api/versioning.md)
- **Ghi chú học tập:** `notes/` (theo từng Phase: hiện có Phase 1–6)

---

## Cài đặt & Chạy Local

### Yêu cầu
- Node.js >= 22
- Docker & Docker Compose

### Các bước chạy nhanh

```bash
# 1. Tạo file biến môi trường
cp .env.example .env

# 2. Cài dependencies (backend + web)
npm install
npm --prefix web install

# 3. Khởi động PostgreSQL (Docker)
docker compose up -d

# 4. Chạy migration & sinh Prisma Client
npx prisma migrate deploy
npm run db:generate

# 5. Chạy 3 process backend + Web (mỗi lệnh ở một terminal)
npm run dev:api        # API          :3000
npm run dev:worker     # Worker       (nhặt execution PENDING)
npm run dev:scheduler  # Scheduler    (quét lịch cron mỗi 5 giây)
npm run dev:web        # Web          :5173, proxy /api → :3000
```

Production (`npm run build:prod` trước): `npm start` (API), `npm run start:worker`, `npm run start:scheduler`.
Có thể chạy nhiều Worker và nhiều Scheduler song song; scheduler dùng advisory lock + unique slot để không tạo trùng execution.

**Reset toàn bộ DB dev** (xóa sạch dữ liệu rồi chạy lại mọi migration; chỉ dùng cho DB dev, không bao giờ chạy trên production):

```bash
npm run db:reset
```

### Web app (`web/`)

- React + Vite + Ant Design; dev server `http://localhost:5173`, proxy `/api` → `http://localhost:3000`.
- Trang: đăng nhập/đăng ký, dashboard, danh sách + editor workflow, chi tiết workflow (các bước, lịch cron, đổi timezone tài khoản)/execution (log, retry, cancel), secrets.
- JWT lưu `localStorage` (1 giờ, không refresh); gặp 401 sẽ xóa session và về trang đăng nhập.
- Production: `npm run build:web`, phục vụ `web/dist` và đặt `VITE_API_BASE_URL` trỏ tới API nếu khác origin.

---

## Lệnh kiểm tra chất lượng

```bash
npm run build   # TypeScript strict typecheck (tsc --noEmit)
npm run lint    # oxlint (gồm rule ADR-001 & Clean Architecture + rule nợ kỹ thuật)
npm test        # Vitest (Unit tests + Integration test với PostgreSQL)
npm run debt:check      # Ngân sách nợ kỹ thuật: 0 error, số warning không vượt .oxlint-baseline
npm run techdebt:check  # Sổ nợ kiến trúc/nghiệp vụ theo từng luật (.tech-debt.json)
npm run techdebt:report # In vị trí vi phạm hiện tại
npm run build:web       # TypeScript + Vite build cho web/
npm run test:web        # Vitest cho web/
```

> **Công cụ cần cho git hooks:** `rg` (ripgrep), `jq`, `fd`. Trên Ubuntu/Debian: `sudo apt install ripgrep jq fd-find` rồi symlink `fd` (gói cài binary tên `fdfind`).

### Git hooks (husky, tự cài khi `npm install`)

| Hook | Kiểm tra | Bỏ qua khi |
|---|---|---|
| `pre-commit` | `debt:check` (< 1s). Nợ giảm → tự hạ và stage `.oxlint-baseline` | Commit không đụng file code |
| `pre-push` | `debt:check` + `tsc` + toàn bộ test, chạy song song. **Bắt buộc PostgreSQL đang chạy** | Push không đụng code (`src/`, `prisma/`, `scripts/`, config) |

Nợ kỹ thuật chỉ được giảm: thêm warning mới (complexity, hàm dài, `console`, `!`...) sẽ bị chặn. Script nằm ở `scripts/debt-check.sh` và `scripts/hooks/`.

---

## Cấu trúc thư mục

```text
├── docs/                 # Tài liệu kiến trúc (C4, ADR, Database, API, Roadmap)
├── notes/                # Ghi chú lý thuyết theo từng Phase
├── prisma/               # Prisma schema & SQL migrations
├── src/
│   ├── entrypoints/      # server.ts (API), worker.ts, scheduler.ts (3 process độc lập)
│   ├── modules/
│   │   ├── auth/         # Layered: đăng ký, đăng nhập, JWT middleware
│   │   ├── workflow/     # Layered: CRUD workflow, Zod validation 3 loại node
│   │   ├── schedule/     # Layered: CRUD lịch cron, tính next_run_at/slots bằng croner
│   │   ├── secret/       # Layered: secret mã hóa AES-256-GCM, tham chiếu ${secret:<name>}
│   │   └── execution/    # Clean Architecture: domain, application, infrastructure, http
│   └── shared/           # Hạ tầng dùng chung: db, config, errors, events, logger
├── web/                  # React + Vite + Ant Design (SPA vận hành)
├── AGENTS.md             # Hướng dẫn bối cảnh & nguyên tắc cho AI Coding Agent
└── docker-compose.yml    # PostgreSQL 16 cho môi trường local
```
