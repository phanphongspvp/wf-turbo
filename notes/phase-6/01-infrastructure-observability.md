# Phase 6 — Bài 1: Infrastructure & Observability

Trạng thái: có **đóng gói Docker, CI GitLab, health liveness, structured log, migration strategy**. Chưa có metrics/tracing/backup/load test.

## 1. Docker image

`Dockerfile` là multi-stage, dùng cho cả API và Worker:

- **Build stage:** `node:22-bookworm-slim`, `npm ci`, `prisma generate`, copy `src` + tsconfig, chạy `tsc -p tsconfig.build.json` ra `dist/`.
- **Runtime stage:** `npm ci --omit=dev --ignore-scripts`, copy `dist`, `prisma`, và Prisma client/engine đã generate từ build stage. Không copy source, không cài devDependency.
- Worker dùng **cùng image**, override command thành `node dist/entrypoints/worker.js`. Không có image riêng cho scheduler vì scheduler chưa tồn tại.
- Chạy bằng user `node` (không phải root), `EXPOSE 3000`, và chạy thẳng `node` (không qua `npm`) để `SIGTERM` tới đúng process — điều kiện để graceful shutdown ADR-004 hoạt động.

## 2. Docker Compose

- `docker-compose.yml` hiện chỉ có **PostgreSQL 16-alpine** cho môi trường dev: volume `wf_pgdata`, healthcheck `pg_isready`, port 5432.
- **Chưa có** service API/Worker/Scheduler, chưa có reverse proxy, TLS, network nội bộ hay production compose.
- Chạy local: `docker compose up -d` → `prisma migrate deploy` → chạy API và Worker bằng hai terminal (README).

## 3. CI/CD

`.gitlab-ci.yml` có hai stage:

| Stage | Nội dung |
|---|---|
| `check` | `db:generate`, `build` (tsc), `lint`, `debt:check`, `techdebt:check` |
| `test` | PostgreSQL 16 service, `prisma migrate deploy` (retry 10 lần), `npm test` |

- Chạy trên mọi MR và nhánh mặc định; cache `node_modules` theo `package-lock.json`.
- **Chưa có stage deploy**, chưa build/push image, chưa chạy migration trên môi trường thật.
- Dùng GitLab CI, không phải GitHub Actions như roadmap gợi ý — chọn theo nơi lưu repo.

## 4. Health check

- API có `GET /health` trả `{ status: 'ok' }`, nằm ngoài prefix `/api/v1`, không cần auth.
- Đây là **liveness** thuần: process còn trả lời HTTP. **Không kiểm tra DB**, không kiểm tra Prisma connection, không phải readiness.
- Worker không có health endpoint; tiến trình chết thì container runtime restart, nhưng không có probe nào phát hiện "sống nhưng không claim được job".
- Dockerfile không có `HEALTHCHECK`; compose chỉ healthcheck PostgreSQL.
- **Việc tiếp theo:** readiness kiểm tra `SELECT 1` + migration đã áp; worker heartbeat ra file/endpoint; tách `/health/live` và `/health/ready`.

## 5. Structured logging và requestId

- Dùng **pino** (`src/shared/logger/logger.ts`); Fastify dùng cùng `loggerConfig`; Worker dùng `logger.child({ component: 'worker' })`. Log là JSON một dòng.
- **requestId:** Fastify sinh `request.id`; error handler trả `requestId` trong mọi response lỗi và log kèm request, để client đối chiếu log server.
- Chưa có correlation ID xuyên API → DB → Worker: `requestId` không được lưu vào `executions`, nên không lần theo một lần chạy từ log API sang log Worker.
- Không log secret/header của bước HTTP; log chỉ message + metadata kỹ thuật.

## 6. Migration strategy

- Mọi thay đổi schema đi qua Prisma Migrate, file SQL có version trong `prisma/migrations/`; CI và môi trường thật dùng `prisma migrate deploy`, không sửa migration đã phát hành.
- `docs/database/migration-strategy.md` quy định: chạy migration **trước** khi start API/Worker; backup trước migration lớn; Expand & Contract cho thay đổi phá vỡ; ưu tiên roll-forward.
- Hiện compose/README vẫn yêu cầu chạy migration thủ công; chưa có entrypoint/init container tự động.

## 7. Chưa làm (đối chiếu roadmap)

| Hạng mục | Trạng thái |
|---|---|
| Prometheus metrics (latency, error rate, queue depth, job time, failure rate) | ❌ Chưa có |
| OpenTelemetry / distributed tracing | ❌ Chưa có |
| Grafana dashboard, alert rules, SLI/SLO/error budget | ❌ Chưa có |
| Backup & restore procedure (`pg_dump`, thử restore) | ❌ Mới là quy định trong tài liệu, chưa có script |
| Load/stress test, đo bottleneck | ❌ Chưa có |
| Reverse proxy + HTTPS (Nginx/Caddy), TLS | ❌ Chưa có |
| Readiness check DB, worker health | ❌ Chưa có |

## 8. Câu hỏi mở

- Metrics lấy từ đâu trước: middleware Fastify cho HTTP, hay instrument trực tiếp Worker/queue?
- Backup: `pg_dump` định kỳ hay PITR (WAL archiving)? RTO/RPO mục tiêu là bao nhiêu?

## Ghi nhớ nhanh

- [ ] Multi-stage Dockerfile dùng chung cho API/Worker, chạy bằng `node` + user không root.
- [ ] Compose hiện chỉ có PostgreSQL — chưa phải production stack; CI có check/test, chưa deploy.
- [ ] `/health` chỉ là liveness, chưa kiểm tra DB/readiness.
- [ ] Pino JSON + `requestId`; chưa có correlation xuyên process; Prisma Migrate + Expand & Contract.

## Thuật ngữ

`Multi-stage Build` · `Container Networking` · `Reverse Proxy` · `TLS` · `CI/CD` · `Liveness vs Readiness` · `Structured Logging` · `Correlation ID` · `Prometheus` · `OpenTelemetry` · `SLI/SLO` · `Expand & Contract`
