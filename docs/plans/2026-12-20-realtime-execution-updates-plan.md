# Realtime execution updates — Implementation Plan

> Thực thi bằng skill `executing-plans`. Bước dùng checkbox `- [ ]`.

**Goal:** Triển khai cập nhật execution theo thời gian thực cho 3 màn hình bằng SSE + outbox, kèm chuyển toàn bộ auth sang cookie HttpOnly + CSRF double-submit.
**Design/ADR:** [design](./2026-12-20-realtime-execution-updates-design.md), [ADR-010](../adr/010-realtime-execution-updates.md), [ADR-011](../adr/011-cookie-auth-csrf.md)
**Architecture:** Modular monolith ADR-001. `auth` sở hữu cookie/CSRF/logout; `execution` ghi event `execution.updated` vào `event_outbox` (ADR-008) trong cùng transaction và sở hữu SSE hub + route `/executions/events`; mỗi API instance dispatch outbox vào `eventBus` in-process rồi hub lọc theo `userId`. Web dùng cookie + `fetch` stream, nhận tín hiệu nhẹ rồi invalidate React Query.

## Global Constraints

- `src/modules/execution/domain/` là TypeScript thuần: không import `@prisma/client`, `fastify`, hay thư viện I/O.
- Import chéo module chỉ qua `index.ts`; không query trực tiếp bảng của module khác.
- Mọi lỗi theo `{ error: { code, message, details?, requestId } }` (`docs/api/error-convention.md`); lỗi 5xx không lộ stack/SQL; tài nguyên người khác trả 404.
- Không thêm Redis/BullMQ/broker hay hạ tầng mới (ADR-002); không transaction xuyên module.
- Event `execution.updated` phải ghi trong **cùng transaction** với thay đổi trạng thái; không bắn event cho từng dòng log.
- Auth: cookie `wf_session` (`HttpOnly; SameSite=Strict; Secure` khi `COOKIE_SECURE=true; Path=/; Max-Age=JWT_EXPIRES_IN`), cookie `wf_csrf` (không HttpOnly); login/register trả `{ user }` không có `accessToken`; CSRF double-submit bắt buộc cho `POST/PATCH/DELETE` có phiên (trừ `/auth/login`, `/auth/register`), thiếu/sai → `403 CSRF_INVALID`.
- SSE: 1 endpoint user-scoped `GET /api/v1/executions/events`; giới hạn mặc định 5 kết nối/user, 5000 toàn cục, buffer 256 KiB, heartbeat 15s; vượt giới hạn → `429 CONNECTION_LIMIT` + `Retry-After`; client backoff 1s → 30s + jitter; debounce invalidate 200ms.
- Không tăng warning oxlint (`.oxlint-baseline`) hay vi phạm `.tech-debt.json`.

## Review Focus

- **Thứ tự CSRF guard vs auth:** `POST /workflows` không có cookie phiên → `401`, không phải `403`; có phiên nhưng thiếu/sai `X-CSRF-Token` → `403`; login/register không cần CSRF. Test ở Task 1.
- **Outbox chỉ ghi khi state thực sự đổi:** `finishExecution` với `lock_version` cũ (`STALE`), `completeStepRecord`/`failStepRecord`/`abortStepRecord` khi step không còn `RUNNING`, `cancel` khi execution đã kết thúc → **không** tạo dòng `execution.updated`. Test ở Task 3.
- **User isolation + nhiều tab + nhiều API instance:** event của user B không tới stream user A; 2 tab cùng user đều nhận; event dispatch trùng không làm hỏng client vì chỉ refetch snapshot. Test hub Task 4 và route Task 5.
- **Backpressure/cleanup SSE:** client chậm (`writableLength` > 256 KiB) bị cắt và xóa khỏi Set; đóng kết nối/heartbeat được dọn; giới hạn per-user/global trả `429`. Test Task 4–5.
- **Reconnect web:** stream đứt/429/503 → backoff + jitter, không spam; khi mở lại thành công phải invalidate snapshot (`['execution']`, `['executions']`) để bù event lỡ. Test Task 6.

---

### Task 1: Auth cookie + CSRF backend

**Files:**
- Modify: `package.json`, `package-lock.json` (thêm dependency `@fastify/cookie`)
- Modify: `src/shared/config/env.ts` (`COOKIE_SECURE`)
- Create: `src/modules/auth/auth.cookies.ts`
- Modify: `src/modules/auth/auth.routes.ts`, `src/modules/auth/index.ts`, `src/entrypoints/api.ts`
- Create: `src/test/auth-cookies.ts` (helper test)
- Test: `src/modules/auth/auth.routes.test.ts`, `src/modules/auth/auth.middleware.test.ts`, `src/modules/auth/auth.rate-limit.integration.test.ts`, `src/modules/execution/http/execution.routes.test.ts`, `src/modules/schedule/schedule.routes.test.ts`, `src/modules/secret/secret.routes.test.ts`, `src/entrypoints/concurrency-policy.integration.test.ts`, `src/entrypoints/v1-flow.integration.test.ts`, `src/entrypoints/v1-hardening.integration.test.ts`
- Modify: `docs/api/error-convention.md` (thêm `403 CSRF_INVALID`, ghi chú auth bằng cookie)

**Interfaces:**
- `src/modules/auth/auth.cookies.ts`:
  - `export const SESSION_COOKIE = 'wf_session'`; `export const CSRF_COOKIE = 'wf_csrf'`
  - `export function setAuthCookies(reply: FastifyReply, token: string): void` — set 2 cookie với thuộc tính ở Global Constraints; `maxAge` lấy từ `JWT_EXPIRES_IN` (parse giây/phút/giờ, mặc định 3600).
  - `export function clearAuthCookies(reply: FastifyReply): void`
  - `export async function csrfGuard(request: FastifyRequest): Promise<void>` — bỏ qua `GET/HEAD/OPTIONS`, `/auth/login`, `/auth/register`; nếu không có cookie `wf_session` thì bỏ qua (để `requireAuth` trả 401); nếu có phiên thì so header `x-csrf-token` với cookie `wf_csrf` bằng `crypto.timingSafeEqual`, thiếu/sai ném `new AppError(403, 'CSRF_INVALID', 'CSRF token không hợp lệ hoặc bị thiếu.')`.
- `src/shared/config/env.ts`: `COOKIE_SECURE: z.enum(['true', 'false']).default('false').transform((v) => v === 'true')`.
- `src/entrypoints/api.ts`: `app.register(fastifyCookie)` trước `fastifyJwt`; `fastifyJwt` thêm `cookie: { cookieName: SESSION_COOKIE, signed: false }`; trong scope `/api/v1` gọi `v1.addHook('preHandler', csrfGuard)` trước khi register routes.
- `auth.routes.ts`: register/login set cookie qua `setAuthCookies(reply, token)` và trả `{ user }` (bỏ `accessToken`); thêm `POST /auth/logout` gọi `clearAuthCookies(reply)` trả `204` (không cần `requireAuth`, vẫn qua `csrfGuard` nếu có phiên).
- `src/test/auth-cookies.ts`:
  - `export interface AuthCookies { userId: string; cookie: string; csrf: string }`
  - `export async function registerWithCookies(app: FastifyInstance, email: string, password = 'password123'): Promise<AuthCookies>` — gọi `POST /api/v1/auth/register`, ghép các `set-cookie` thành header `Cookie: wf_session=...; wf_csrf=...`, đọc giá trị `wf_csrf`.
  - `export function authHeaders(auth: AuthCookies, method: 'GET' | 'POST' | 'PATCH' | 'DELETE'): Record<string, string>` — luôn `{ cookie: auth.cookie }`; thêm `{ 'x-csrf-token': auth.csrf }` nếu method khác GET.

- [ ] **Step 1: Viết test fail** — `auth.routes.test.ts`: register/login trả `{ user }` không có `accessToken`; response có `set-cookie` chứa `wf_session` với `HttpOnly`, `SameSite=Strict`, `Path=/` và `wf_csrf` không HttpOnly; `GET /me` với cookie hợp lệ → 200, thiếu cookie → 401; `PATCH /me` có cookie thiếu header → 403 `CSRF_INVALID`, có header đúng → 200; `POST /auth/logout` trả 204 và xóa cookie (`Max-Age=0`). `auth.middleware.test.ts`: verify JWT từ cookie thay vì Authorization header (token hợp lệ → 200; thiếu/rác/hết hạn → 401). Thêm test: `POST /workflows` không có cookie → 401 (không phải 403).
- [ ] **Step 2: Chạy, xác nhận FAIL** — `npx vitest run src/modules/auth` → FAIL vì chưa có cookie/CSRF/logout và response còn `accessToken`.
- [ ] **Step 3: Implement** — cài `@fastify/cookie`; tạo `auth.cookies.ts`; cập nhật `env.ts`, `api.ts`, `auth.routes.ts`, `index.ts`; tạo `src/test/auth-cookies.ts`; cập nhật các test còn dùng `Bearer`/`accessToken` sang `registerWithCookies` + `authHeaders` (giữ nguyên assertion nghiệp vụ, thêm header CSRF cho request đổi trạng thái).
- [ ] **Step 4: Chạy, xác nhận PASS** — `npx vitest run src/modules/auth src/modules/execution/http/execution.routes.test.ts src/modules/schedule/schedule.routes.test.ts src/modules/secret/secret.routes.test.ts src/entrypoints` → PASS; `npm run build` → PASS.
- [ ] **Step 5: Commit** — `git commit -m "feat(auth): use HttpOnly cookies and CSRF double-submit"`.

### Task 2: Web cookie auth + CSRF client

**Files:**
- Modify: `web/src/api/client.ts`, `web/src/api/auth.ts`, `web/src/api/types.ts`
- Delete: `web/src/auth/token.ts`, `web/src/auth/token.test.ts`
- Modify: `web/src/auth/RequireAuth.tsx`, `web/src/components/AppLayout.tsx`, `web/src/pages/LoginPage.tsx`, `web/src/App.tsx`
- Test: `web/src/api/client.test.ts`, `web/src/api/api.test.ts`, `web/src/auth/RequireAuth.test.tsx`, `web/src/pages/LoginPage.test.tsx`

**Interfaces:**
- `web/src/api/client.ts`: export `API_BASE`; bỏ `token?: string | null` khỏi `ApiRequestInit`; `apiFetch` luôn `credentials: 'include'`; với method không thuộc `GET/HEAD/OPTIONS`, đọc cookie `wf_csrf` từ `document.cookie` và gắn `X-CSRF-Token` nếu có; bỏ `Authorization`; 401 luôn gọi `unauthorizedHandler` (nếu có) rồi ném `ApiError`.
- `web/src/api/types.ts`: `LoginResponse = { user: AuthUser }`.
- `web/src/api/auth.ts`: `login`/`register` trả `Promise<LoginResponse>`; thêm `export function logout(): Promise<void>` gọi `POST /auth/logout`.
- `web/src/auth/RequireAuth.tsx`: dùng `useQuery({ queryKey: ['me'], queryFn: getMe, retry: false })`; loading → `<Spin />`; lỗi → `<Navigate to="/login" ... />`; thành công → children. `AppLayout` đọc `me` cùng query key để hiển thị email; logout gọi `await logout()` rồi `queryClient.clear()` + điều hướng `/login` (lỗi mạng vẫn xóa local và điều hướng).
- `LoginPage.tsx`: bỏ `tokenStore.set`, sau login/register chỉ `queryClient.invalidateQueries({ queryKey: ['me'] })` rồi navigate.
- `App.tsx`: unauthorized handler không gọi `tokenStore`; chỉ `queryClient.clear()` và `window.location.assign('/login')`.

- [ ] **Step 1: Viết test fail** — `client.test.ts`: POST gắn `credentials: 'include'` + `X-CSRF-Token` lấy từ `document.cookie`, không có `Authorization`; GET không gắn CSRF; 401 gọi unauthorized handler. `api.test.ts`: bỏ localStorage token, test `logout()` gọi POST `/auth/logout` kèm CSRF. `RequireAuth.test.tsx`: `/me` thành công render children; 401 → chuyển `/login`. `LoginPage.test.tsx`: login thành công không ghi localStorage `wf.session` và điều hướng.
- [ ] **Step 2: Chạy, xác nhận FAIL** — `npm run test:web -- --run src/api src/auth src/pages/LoginPage.test.tsx` → FAIL vì còn dùng token/localStorage.
- [ ] **Step 3: Implement** — sửa client/auth/types/pages/RequireAuth/AppLayout; xóa `token.ts` + test; cập nhật các test khác nếu còn import `tokenStore` (ví dụ `ScheduleSection.test.tsx` nếu có).
- [ ] **Step 4: Chạy, xác nhận PASS** — `npm run test:web` → PASS; `npm run build:web` → PASS.
- [ ] **Step 5: Commit** — `git commit -m "feat(web): authenticate with cookies and send CSRF header"`.

### Task 3: Outbox `execution.updated` trong module execution

**Files:**
- Create: `src/modules/execution/infrastructure/execution-events.ts`
- Modify: `src/modules/execution/infrastructure/prisma-execution.repository.ts`, `prisma-execution.scheduled.ts`, `prisma-execution-step.writes.ts`, `prisma-execution.finish.ts`, `postgres-job-queue.ts`
- Test: `src/modules/execution/infrastructure/execution-events.integration.test.ts`; cập nhật test hiện có nếu đếm outbox

**Interfaces:**
- `execution-events.ts`:
  - `export interface ExecutionUpdatedPayload { executionId: string; workflowId: string; userId: string; status: string }`
  - `export function enqueueExecutionUpdated(tx: Prisma.TransactionClient, payload: ExecutionUpdatedPayload): Promise<void>` — gọi `enqueueEvent(tx, 'execution.updated', payload)`.
  - `export function userIdFromSnapshot(snapshot: unknown): string` — đọc `(snapshot as { userId?: unknown }).userId`, ném lỗi nếu không phải string.
  - `export async function executionTarget(tx: Prisma.TransactionClient, executionId: string): Promise<{ workflowId: string; userId: string; status: string } | null>` — `tx.execution.findUnique({ where: { id: executionId }, select: { workflowId: true, workflowSnapshot: true, status: true } })` rồi map.
- Các write sau bọc `prisma.$transaction` và gọi `enqueueExecutionUpdated` trong cùng transaction:
  - `createPending`, `replaceActiveAndCreatePending` (hủy execution active: event `CANCELLED` cho từng id + event `PENDING` cho execution mới), `cancel` (chỉ khi `updateMany.count === 1`, event `CANCELLED`), `cancelActiveByWorkflow` (mỗi execution bị hủy 1 event `CANCELLED`).
  - `createScheduledPending` (PENDING), `createScheduledSkipped` (SKIPPED); nhánh REPLACE cũng bắn `CANCELLED` cho execution cũ.
  - `createStepRecord` (event với status execution hiện tại), `completeStepRecord`/`failStepRecord` (chỉ khi update count === 1), `abortStepRecord` (raw SQL trả count; chỉ khi count === 1).
  - `finishExecution`: event `SUCCEEDED`/`FAILED` hoặc `PENDING` khi `RETRIED`; không event khi `STALE`; vẫn giữ `execution.succeeded`/`execution.failed` như cũ.
  - `PostgresJobQueue.claimNextPendingJob`: event `RUNNING` trong cùng transaction claim.
  - `PostgresJobQueue.release`: bọc transaction, nếu release thành công (`count === 1`) bắn event `PENDING`.
  - `PostgresJobQueue.reapExpiredLeases`: `RETURNING e.id, e.workflow_id, (e.workflow_snapshot->>'userId') AS user_id`; tạo cả `execution.failed` và `execution.updated` (`FAILED`).

- [ ] **Step 1: Viết test fail** — `execution-events.integration.test.ts` (DB thật): mỗi trigger (tạo manual PENDING, cancel, replace, schedule PENDING/SKIPPED, claim RUNNING, step start/complete/fail/abort, finish SUCCEEDED/FAILED/RETRIED, release, reap) tạo đúng 1 dòng `event_outbox` topic `execution.updated` với payload `{ executionId, workflowId, userId, status }`; các case stale (finish lock_version cũ, step không còn RUNNING, cancel execution đã kết thúc) **không** tạo dòng mới.
- [ ] **Step 2: Chạy, xác nhận FAIL** — `npx vitest run src/modules/execution/infrastructure/execution-events.integration.test.ts` → FAIL vì chưa có event `execution.updated`.
- [ ] **Step 3: Implement** — tạo helper; sửa các write/queue như Interfaces; đảm bảo không query bảng module khác.
- [ ] **Step 4: Chạy, xác nhận PASS** — `npx vitest run src/modules/execution src/entrypoints` → PASS; `npm run build` → PASS.
- [ ] **Step 5: Commit** — `git commit -m "feat(execution): enqueue execution.updated events in outbox"`.

### Task 4: SSE hub

**Files:**
- Create: `src/modules/execution/http/sse-hub.ts`
- Test: `src/modules/execution/http/sse-hub.test.ts`

**Interfaces:**
- `export interface SseConnection { send(chunk: string): void; close(): void; isBackpressured(): boolean }`
- `export class ExecutionEventHub`:
  - `constructor(options?: { maxPerUser?: number; maxTotal?: number })` — mặc định `5` và `5000`.
  - `register(userId: string, connection: SseConnection): void` — vượt `maxPerUser` hoặc `maxTotal` ném `AppError(429, 'CONNECTION_LIMIT', 'Quá nhiều kết nối realtime. Vui lòng thử lại sau.')`.
  - `unregister(userId: string, connection: SseConnection): void`
  - `broadcast(payload: ExecutionUpdatedPayload): void` — chỉ gửi cho connection của `payload.userId`; nội dung `event: execution.updated\ndata: ${JSON.stringify({ executionId, workflowId, status })}\n\n` (không có `userId`); connection `isBackpressured()` → `close()` + `unregister`, không gửi; lỗi `send` cũng close + unregister.
  - `connectionCount(userId?: string): number`
  - `closeAll(): void`

- [ ] **Step 1: Viết test fail** — `sse-hub.test.ts`: đăng ký 2 user, broadcast user A → chỉ connection A nhận, data không chứa `userId`; 2 tab cùng user đều nhận; vượt `maxPerUser`/`maxTotal` ném `429 CONNECTION_LIMIT`; connection `isBackpressured()` bị close + xóa khỏi count; `unregister`/`closeAll` dọn đúng.
- [ ] **Step 2: Chạy, xác nhận FAIL** — `npx vitest run src/modules/execution/http/sse-hub.test.ts` → FAIL vì chưa có hub.
- [ ] **Step 3: Implement** — tạo `sse-hub.ts` dùng `Map<string, Set<SseConnection>>`; không import Prisma/fastify.
- [ ] **Step 4: Chạy, xác nhận PASS** — cùng lệnh → PASS; `npm run build` → PASS.
- [ ] **Step 5: Commit** — `git commit -m "feat(execution): add SSE hub with limits and backpressure"`.

### Task 5: SSE route + eventBus wiring + config

**Files:**
- Modify: `src/shared/config/env.ts` (`SSE_MAX_CONNECTIONS_PER_USER` default `5`, `SSE_MAX_CONNECTIONS` default `5000`, `SSE_MAX_BUFFER_BYTES` default `262144`, `SSE_HEARTBEAT_MS` default `15000`; dùng `z.coerce.number().int().positive()`)
- Modify: `src/shared/events/event-bus.ts` — thêm `off<T>(eventName: string, handler: (payload: T) => void | Promise<void>): void`
- Modify: `src/modules/execution/http/execution.routes.ts`, `src/modules/execution/index.ts`
- Test: `src/shared/events/outbox.test.ts` (hoặc test nhỏ cho `off`), `src/modules/execution/http/execution-events.integration.test.ts`

**Interfaces:**
- `createExecutionRoutes(useCases: ExecutionUseCases)`:
  - tạo `hub = new ExecutionEventHub({ maxPerUser: env.SSE_MAX_CONNECTIONS_PER_USER, maxTotal: env.SSE_MAX_CONNECTIONS })`;
  - `const onEvent = (payload: ExecutionUpdatedPayload) => hub.broadcast(payload); eventBus.on('execution.updated', onEvent);`
  - `app.addHook('onClose', async () => { eventBus.off('execution.updated', onEvent); hub.closeAll(); });`
  - đăng ký `GET /executions/events` (đặt trước `GET /executions/:id`):
    - kiểm tra giới hạn trước khi hijack: gọi `hub.register(userId, connection)` sau khi tạo adapter; nếu ném `AppError` → set `Retry-After: 5` và để error handler trả khuôn lỗi; không gọi `reply.hijack()`.
    - thành công: `reply.hijack()`; `reply.raw.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache', 'Connection': 'keep-alive', 'X-Accel-Buffering': 'no' })`; ghi `event: ready\ndata: {}\n\n`.
    - adapter `SseConnection`: `send` gọi `reply.raw.write(chunk)`; `isBackpressured` kiểm tra `reply.raw.writableLength > env.SSE_MAX_BUFFER_BYTES`; `close` gọi `reply.raw.destroy()`.
    - heartbeat `setInterval(() => { if (connection.isBackpressured()) { cleanup(); return; } reply.raw.write(': ping\n\n'); }, env.SSE_HEARTBEAT_MS)` (unref timer); `reply.raw.on('close', cleanup)` và `reply.raw.on('error', cleanup)`; `cleanup` clearInterval + `hub.unregister(userId, connection)` một lần.
    - `requireAuth` đã gắn qua `app.addHook('preHandler', requireAuth)` của execution routes.
- `src/modules/execution/index.ts`: export thêm `ExecutionEventHub` nếu cần test; hub nằm trong closure `createExecutionRoutes`.

- [ ] **Step 1: Viết test fail** — `execution-events.integration.test.ts`: dùng `app.listen({ port: 0, host: '127.0.0.1' })` + `fetch` (Node) với header `Cookie` của user A; đọc stream thấy `event: ready`; `eventBus.emit('execution.updated', payloadA)` → stream nhận `event: execution.updated` với data `{ executionId, workflowId, status }`, không có `userId`; emit payloadB (user khác) → không nhận; mở tab thứ 2 cùng user A → cả hai nhận; mở quá 5 kết nối/user → kết nối thứ 6 trả `429` + `Retry-After` + `CONNECTION_LIMIT`; đóng stream → hub connection count về 0. Thêm test `eventBus.off`: handler đã off không được gọi.
- [ ] **Step 2: Chạy, xác nhận FAIL** — `npx vitest run src/modules/execution/http/execution-events.integration.test.ts` → FAIL vì chưa có route/hub.
- [ ] **Step 3: Implement** — thêm env, `eventBus.off`, hub wiring, route streaming; cập nhật `docs/api/error-convention.md` thêm `429 CONNECTION_LIMIT`.
- [ ] **Step 4: Chạy, xác nhận PASS** — `npx vitest run src/modules/execution/http/execution-events.integration.test.ts src/shared/events` → PASS; `npm run build` → PASS.
- [ ] **Step 5: Commit** — `git commit -m "feat(execution): stream execution.updated over SSE"`.

### Task 6: Web SSE client + bỏ polling

**Files:**
- Create: `web/src/api/events.ts`, `web/src/lib/useExecutionEvents.ts`
- Modify: `web/src/components/AppLayout.tsx`, `web/src/pages/ExecutionDetailPage.tsx`, `web/src/pages/DashboardPage.tsx`
- Test: `web/src/api/events.test.ts`, `web/src/lib/useExecutionEvents.test.tsx`

**Interfaces:**
- `web/src/api/events.ts`:
  - `export interface ExecutionUpdatedEvent { executionId: string; workflowId: string; status: string }`
  - `export function extractSseEvents(buffer: string): { events: Array<{ event: string; data: string }>; rest: string }` — tách các block `\n\n`, bỏ comment `:`; trả phần dư chưa đủ block.
  - `export function openExecutionEventStream(options: { onEvent: (event: ExecutionUpdatedEvent) => void; onOpen: () => void; onDisconnected: () => void; signal: AbortSignal }): void` — vòng lặp fetch `${API_BASE}/executions/events` với `headers: { Accept: 'text/event-stream' }`, `credentials: 'include'`, `signal`; response ok → `onOpen()`, đọc `response.body.getReader()`, decode UTF-8 stream, gọi `extractSseEvents`, với event `execution.updated` parse JSON rồi `onEvent`; kết thúc/lỗi/!ok → `onDisconnected()`, chờ backoff lũy thừa 1s → 30s + jitter (`delay * (0.5 + Math.random() * 0.5)`); nếu `Retry-After` header thì tôn trọng (giây); `AbortSignal` dừng ngay và không reconnect; 401 gọi `unauthorizedHandler`? Không import vòng — dùng `apiFetch`? Thực tế gọi `setUnauthorizedHandler` qua callback? Đơn giản: nếu status 401 gọi `window.location.assign('/login')` hoặc export `handleUnauthorized`; ghi rõ trong interface: 401 → `window.location.assign('/login')` và dừng.
- `web/src/lib/useExecutionEvents.ts`:
  - `export function useExecutionEvents(): boolean` — `useQueryClient()`; `useEffect` mở stream với `AbortController`; debounce invalidate 200ms:
    - `onEvent(event)`: gom `executionId` vào Set chờ; sau 200ms `queryClient.invalidateQueries({ queryKey: ['execution', id] })` cho từng id và `queryClient.invalidateQueries({ queryKey: ['executions'] })`.
    - `onOpen()`: invalidate `['execution']` và `['executions']` (snapshot bù event lỡ).
  - trả `connected` boolean (true sau `onOpen`, false khi `onDisconnected`).
- `AppLayout.tsx`: gọi `const connected = useExecutionEvents();`; hiển thị cạnh email `<Tag color={connected ? 'green' : 'orange'}>{connected ? 'Realtime' : 'Đang kết nối lại...'}</Tag>` (hoặc Typography.Text); giữ logout cookie.
- `ExecutionDetailPage.tsx`: bỏ `refetchInterval` ở query execution và logs (giữ nút Làm mới).
- `DashboardPage.tsx`: bỏ `refetchInterval: 10_000`.

- [ ] **Step 1: Viết test fail** — `events.test.ts`: `extractSseEvents` ghép chunk bị cắt giữa dòng; parse `event: execution.updated`; `openExecutionEventStream` với fetch mock stream: gọi `onOpen` + `onEvent`, khi stream kết thúc backoff rồi reconnect (fake timers), abort dừng, 429 đọc `Retry-After`. `useExecutionEvents.test.tsx`: mock stream gọi `onEvent` với `{ executionId: 'e1' }` → sau debounce 200ms invalidate `['execution','e1']` và `['executions']` (spy `queryClient.invalidateQueries`); `onOpen` invalidate snapshot; unmount abort.
- [ ] **Step 2: Chạy, xác nhận FAIL** — `npm run test:web -- --run src/api/events.test.ts src/lib/useExecutionEvents.test.tsx` → FAIL vì chưa có stream/hook.
- [ ] **Step 3: Implement** — tạo `events.ts`, `useExecutionEvents.ts`; gắn hook trong `AppLayout`; bỏ `refetchInterval` ở 2 trang.
- [ ] **Step 4: Chạy, xác nhận PASS** — `npm run test:web` → PASS; `npm run build:web` → PASS.
- [ ] **Step 5: Commit** — `git commit -m "feat(web): update executions in realtime over SSE"`.

### Task 7: Tài liệu, notes, kiểm chứng

**Files:**
- Modify: `docs/api/openapi.yaml`, `docs/api/features.md`, `docs/api/examples.md`, `docs/api/error-convention.md`
- Modify: `README.md`
- Create: `notes/phase-4/04-realtime-execution-updates.md`
- Modify: `docs/plans/2026-12-20-realtime-execution-updates-design.md` nếu có chi tiết triển khai cần đồng bộ

**Interfaces:**
- OpenAPI: bỏ Bearer security scheme, mô tả auth bằng cookie `wf_session`; login/register response chỉ `{ user }`; thêm `POST /auth/logout` (204); thêm `GET /executions/events` (`text/event-stream`, mô tả event `execution.updated`, `ready`, lỗi 429); ghi header `X-CSRF-Token` cho method đổi trạng thái.
- `features.md` / `examples.md`: ví dụ đăng nhập bằng cookie + CSRF header; ví dụ SSE event; mã lỗi mới `CSRF_INVALID` (403), `CONNECTION_LIMIT` (429).
- `README.md`: cập nhật bảng tiến độ Phase 4 (realtime ✅), mục Web app (auth cookie, realtime SSE), ghi chú env `COOKIE_SECURE` và các biến SSE.
- `notes/phase-4/04-realtime-execution-updates.md`: ghi quyết định, trade-off, cách vận hành, trả lời câu hỏi roadmap về realtime/scale.

- [ ] **Step 1:** Cập nhật OpenAPI/features/examples/error-convention/README/notes.
- [ ] **Step 2:** Chạy toàn bộ kiểm chứng: `npm run build`, `npm run lint`, `npm run debt:check`, `npm run techdebt:check`, `npm test`, `npm run build:web`, `npm run test:web` → tất cả PASS.
- [ ] **Step 3:** Chạy thử thủ công API + worker + web: đăng nhập thấy cookie `wf_session` HttpOnly; tạo workflow có bước delay/http; bấm chạy; trang chi tiết tự đổi `PENDING → RUNNING → SUCCEEDED` và log/bước cập nhật không cần refresh; dashboard/lịch sử workflow tự cập nhật; tắt API rồi bật lại thấy web tự reconnect và refetch đúng trạng thái.
- [ ] **Step 4: Commit** — `git commit -m "docs: document realtime execution updates and cookie auth"`.

---

## Ma trận AC → Task

| AC | Task |
|---|---|
| AC1, AC2, AC3 | Task 1, Task 2 |
| AC4 | Task 4, Task 5 |
| AC5 | Task 3 |
| AC6 | Task 4, Task 5 |
| AC7, AC8 | Task 6 |
| AC9, AC10 | Task 4, Task 5 |
| AC11 | Task 7 |
