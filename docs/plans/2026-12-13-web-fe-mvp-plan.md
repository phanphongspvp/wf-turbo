# Web FE vận hành (MVP) — Implementation Plan

> Thực thi bằng skill `executing-plans`. Bước dùng checkbox `- [ ]`.

**Goal:** Dựng web app React + Ant Design trong `web/` để đăng nhập, quản lý workflow/execution/secret và dashboard, kèm endpoint `GET /api/v1/executions` cho dữ liệu xuyên workflow.

**Design/ADR:** `docs/plans/2026-12-13-web-fe-mvp-design.md`
**Architecture:** Backend giữ nguyên nghiệp vụ, chỉ thêm 1 endpoint đọc có phân trang. FE là SPA riêng, gọi API qua `/api/v1`, dùng TanStack Query cho cache/invalidate; form editor map sang payload backend và validate graph phía client như lớp UX.

## Global Constraints

- Không sửa `prisma/schema.prisma`, không tạo migration.
- Mọi lỗi hiển thị theo `docs/api/error-convention.md`; 5xx không lộ chi tiết.
- Không log/hiển thị value secret hoặc header HTTP.
- Backend là source of truth; FE validation chỉ hỗ trợ UX.
- `steps[0]` là bước bắt đầu; `position` chỉ là thứ tự hiển thị.
- FE dùng TypeScript strict, không `any`; file < 300 dòng, hàm < 60 dòng (rule oxlint hiện có).
- Chỉ commit trên nhánh `feat/web-fe-mvp`.

## Review Focus

- 401 (token hết hạn/không hợp lệ) phải xóa session và về `/login`, không lặp vô hạn.
- Dashboard/list xuyên workflow không được lộ execution của user khác hoặc workflow đã xóa mềm.
- Validate graph FE phải khớp backend ở: trùng `stepKey`, đích không tồn tại, self-loop, chu trình, unreachable.
- Editor phải giữ `steps[0]` là điểm bắt đầu khi thêm/xóa/đổi thứ tự bước.
- Không có màn hình nào hiển thị value/ciphertext của secret.

---

### Task 1: Repository `listByUser` + port

**Files:**
- Modify: `src/modules/execution/application/ports.ts`
- Modify: `src/modules/execution/infrastructure/prisma-execution.repository.ts`
- Modify: `src/modules/execution/application/execution.use-cases.test.ts` (thêm stub `listByUser` vào `fakeRepo`)
- Test: `src/modules/execution/infrastructure/prisma-execution.list-by-user.test.ts`

**Interfaces:**
- Produces:
  ```ts
  listByUser(
    userId: string,
    options: { cursor?: string; limit: number; status?: ExecutionStatus },
  ): Promise<ExecutionListPage>
  ```

- [x] **Step 1: Viết test fail** — tạo 2 user, mỗi user 1 workflow + execution; gọi `repo.listByUser(userA.id, { limit: 10 })`; assert chỉ thấy execution của A; test thêm: lọc `status: 'FAILED'`, và cursor `limit: 1` trả `hasMore: true` + `nextCursor` khác null. Test workflow `deletedAt` khác null không xuất hiện.
- [x] **Step 2: Chạy, xác nhận FAIL** — `npx vitest run src/modules/execution/infrastructure/prisma-execution.list-by-user.test.ts` → FAIL vì `listByUser` chưa tồn tại.
- [x] **Step 3: Implement** — thêm method vào port; trong repository dùng `where: { workflow: { userId, deletedAt: null }, status?, cursor OR như listByWorkflow }`, `orderBy [{ createdAt: 'desc' }, { id: 'desc' }]`, `take: limit + 1`; tái dùng `encodeCursor`/`decodeCursor`.
- [x] **Step 4: Chạy, xác nhận PASS** — cùng lệnh → PASS; chạy `npx tsc --noEmit` → PASS (đã cập nhật `fakeRepo`).
- [x] **Step 5: Commit** — `git commit -m "feat: execution repository list across user's workflows"`.

### Task 2: Use case + route `GET /executions` + integration test

**Files:**
- Modify: `src/modules/execution/application/execution.use-cases.ts`
- Modify: `src/modules/execution/http/execution.routes.ts`
- Test: `src/modules/execution/http/execution.routes.test.ts`

**Interfaces:**
- Consumes: `repo.listByUser` từ Task 1.
- Produces:
  ```ts
  listUserExecutions(params: {
    userId: string; cursor?: string; limit: number; status?: ExecutionStatus;
  }): Promise<ExecutionListPage>
  // GET /api/v1/executions?status&cursor&limit
  // 200 { data: ExecutionSummaryResponse[], pagination: { nextCursor, hasMore } }
  ```

- [ ] **Step 1: Viết test fail** — dùng `buildApp().inject`: đăng ký 2 user; user A tạo workflow + chạy 2 execution (`POST /workflows/:id/executions`), user B tạo 1. Assert `GET /api/v1/executions` của A trả đúng 2, không có của B; `?status=PENDING` lọc đúng; `?limit=1` có `pagination.hasMore=true` và `nextCursor`; không token → 401.
- [ ] **Step 2: Chạy, xác nhận FAIL** — `npx vitest run src/modules/execution/http/execution.routes.test.ts` → 404/route chưa có.
- [ ] **Step 3: Implement** — thêm use case gọi `repo.listByUser`; thêm route trong `registerQueryRoutes` **trước** `/executions/:id`; dùng `listQuerySchema` (cursor/limit/status) và `toExecutionSummary` như route theo workflow.
- [ ] **Step 4: Chạy, xác nhận PASS** — cùng lệnh → PASS; `npm run build` → PASS.
- [ ] **Step 5: Commit** — `git commit -m "feat: list executions across user's workflows"`.

### Task 3: Tài liệu endpoint mới

**Files:**
- Modify: `docs/api/features.md`
- Modify: `docs/api/openapi.yaml`

- [ ] **Step 1: Sửa features** — thêm dòng `GET /executions` vào bảng Execution: lịch sử xuyên workflow của user, lọc status, cursor.
- [ ] **Step 2: Sửa OpenAPI** — thêm path `/executions` (GET) với `status`, `cursor`, `limit`; response `{ data: ExecutionSummary[], pagination }` (có thể `$ref` tới schema mới `ExecutionSummary` tái dùng từ `ExecutionDetail`).
- [ ] **Step 3: Kiểm chứng** — `python3 -c "import yaml;yaml.safe_load(open('docs/api/openapi.yaml'))"` → không lỗi.
- [ ] **Step 4: Commit** — `git commit -m "docs: document cross-workflow executions endpoint"`.

### Task 4: Scaffold `web/` + tooling

**Files:**
- Create: `web/package.json`, `web/tsconfig.json`, `web/tsconfig.node.json`, `web/vite.config.ts`, `web/vitest.config.ts`, `web/index.html`
- Create: `web/src/main.tsx`, `web/src/App.tsx`, `web/src/styles.css`, `web/src/vite-env.d.ts`
- Modify: `package.json` (root scripts `dev:web`, `build:web`, `test:web`)
- Modify: `.oxlintrc.json` (override `web/**/*.{ts,tsx}`: tắt `max-lines`, giữ correctness/`no-explicit-any`)
- Modify: `.gitignore` (thêm `web/dist/` nếu cần)

**Interfaces:**
- Dependencies: `react`, `react-dom`, `react-router-dom`, `antd`, `@ant-design/icons`, `@tanstack/react-query`, `dayjs`, `zod`.
- Dev: `vite`, `@vitejs/plugin-react`, `typescript`, `vitest`, `jsdom`, `@testing-library/react`, `@testing-library/user-event`, `@types/react`, `@types/react-dom`.

- [ ] **Step 1: Tạo file cấu hình** — Vite `base: '/'`, `server.proxy['/api'] = 'http://localhost:3000'`; Vitest `environment: 'jsdom'`, `include: ['src/**/*.test.{ts,tsx}']`, setup file.
- [ ] **Step 2: Cài dependency** — `npm --prefix web install` (không đụng lock backend).
- [ ] **Step 3: App tối thiểu** — `App.tsx` render tiêu đề; `main.tsx` mount; import `antd/dist/reset.css`.
- [ ] **Step 4: Kiểm chứng** — `npm --prefix web run build` → PASS; `npm --prefix web test` → PASS (chưa có test thì 0 file, chấp nhận); `npm run lint` → PASS.
- [ ] **Step 5: Commit** — `git commit -m "chore: scaffold React web app"`.

### Task 5: API client, types, token storage

**Files:**
- Create: `web/src/api/types.ts`, `web/src/api/client.ts`, `web/src/api/client.test.ts`
- Create: `web/src/auth/token.ts`, `web/src/auth/token.test.ts`

**Interfaces:**
- Produces:
  ```ts
  class ApiError extends Error { status: number; code: string; details?: Array<{field:string;reason:string}>; requestId?: string }
  function apiFetch<T>(path: string, init?: RequestInit & { token?: string | null }): Promise<T>
  function setUnauthorizedHandler(fn: () => void): void
  const tokenStore = { get(): string | null; set(token: string, user: AuthUser): void; clear(): void; user(): AuthUser | null; isValid(): boolean }
  ```
- Token JWT decode `exp` (base64url) để `isValid()`.

- [ ] **Step 1: Viết test fail** — `token.test.ts`: set → get/user; token hết hạn (`exp` quá khứ) → `isValid()` false; clear → null. `client.test.ts`: mock `fetch` trả lỗi `{error:{code,message,requestId}}` → `apiFetch` ném `ApiError` đúng field; 401 gọi handler; header `Authorization` được gắn.
- [ ] **Step 2: Chạy, xác nhận FAIL** — `npm --prefix web test` → FAIL vì module chưa có.
- [ ] **Step 3: Implement** — client tự parse JSON, ném `ApiError`; 204 trả `undefined`; token lưu key `wf.session`.
- [ ] **Step 4: Chạy, xác nhận PASS** — `npm --prefix web test` → PASS.
- [ ] **Step 5: Commit** — `git commit -m "feat(web): API client and session storage"`.

### Task 6: App shell, router, login

**Files:**
- Create: `web/src/auth/RequireAuth.tsx`, `web/src/components/AppLayout.tsx`, `web/src/pages/LoginPage.tsx`
- Create: `web/src/auth/RequireAuth.test.tsx`, `web/src/pages/LoginPage.test.tsx`
- Modify: `web/src/App.tsx`, `web/src/main.tsx`

**Interfaces:**
- Routes: `/login`; protected `/dashboard`, `/workflows`, `/workflows/new`, `/workflows/:id`, `/executions/:id`, `/secrets`; `/` redirect `/dashboard`.
- `RequireAuth` đọc `tokenStore.isValid()`, nếu không hợp lệ `<Navigate to="/login" state={{ returnTo }} replace />`.
- Login gọi `apiFetch('/auth/login' | '/auth/register')`, lưu session, điều hướng `returnTo ?? '/dashboard'`.

- [ ] **Step 1: Viết test fail** — `RequireAuth.test.tsx`: không token → render login text; có token hợp lệ → render children. `LoginPage.test.tsx`: submit form gọi API (mock) và lưu token.
- [ ] **Step 2: Chạy, xác nhận FAIL** — `npm --prefix web test` → FAIL do component chưa có.
- [ ] **Step 3: Implement** — AntD `Form`, `Layout` sider (Dashboard/Workflows/Secrets), header email + logout; `ConfigProvider` locale `viVN`; QueryClient mặc định `retry: 1`, `refetchOnWindowFocus: false`.
- [ ] **Step 4: Chạy, xác nhận PASS** — `npm --prefix web test` → PASS; build PASS.
- [ ] **Step 5: Commit** — `git commit -m "feat(web): app shell, auth guard and login"`.

### Task 7: Validate graph phía client

**Files:**
- Create: `web/src/lib/workflow-graph.ts`, `web/src/lib/workflow-graph.test.ts`

**Interfaces:**
- Produces:
  ```ts
  type GraphIssue = { stepKey?: string; field?: string; message: string };
  function validateWorkflowGraph(steps: Array<{ stepKey: string; type: string; nextStepKey?: string|null; onTrueStepKey?: string|null; onFalseStepKey?: string|null }>): GraphIssue[]
  ```
- Luật: key rỗng/trùng; đích không tồn tại; self-loop; chu trình (DFS); unreachable từ `steps[0]`.

- [ ] **Step 1: Viết test fail** — 6 case: valid chain, duplicate key, dangling target, self-loop, cycle A→B→A, unreachable step.
- [ ] **Step 2: Chạy, xác nhận FAIL** — `npm --prefix web test` → FAIL.
- [ ] **Step 3: Implement** — DFS 3 trạng thái + BFS reachability, trả message tiếng Việt khớp backend.
- [ ] **Step 4: Chạy, xác nhận PASS** — PASS.
- [ ] **Step 5: Commit** — `git commit -m "feat(web): client-side workflow graph validation"`.

### Task 8: Form ↔ payload mapping

**Files:**
- Create: `web/src/lib/workflow-form.ts`, `web/src/lib/workflow-form.test.ts`, `web/src/api/types.ts` (bổ sung type workflow/step)

**Interfaces:**
- Produces:
  ```ts
  interface StepFormValue { stepKey: string; type: 'http'|'condition'|'delay'; http?: {...}; condition?: {...}; delay?: {...}; nextStepKey?: string|null; onTrueStepKey?: string|null; onFalseStepKey?: string|null }
  function toWorkflowPayload(values: WorkflowFormValues): WorkflowInput
  function toFormValues(workflow: Workflow): WorkflowFormValues
  function makeStepKey(prefix: string, existing: string[]): string
  ```

- [ ] **Step 1: Viết test fail** — HTTP headers `[{key:'Authorization',value:'x'}]` → record; body JSON string → object; body JSON hỏng → throw message; `timeoutMs` rỗng → bỏ field; condition value kiểu number/boolean giữ đúng; round-trip workflow có 2 bước.
- [ ] **Step 2: Chạy, xác nhận FAIL** — FAIL.
- [ ] **Step 3: Implement** — hàm thuần, không phụ thuộc React/AntD.
- [ ] **Step 4: Chạy, xác nhận PASS** — PASS.
- [ ] **Step 5: Commit** — `git commit -m "feat(web): workflow form mapping"`.

### Task 9: Trang danh sách workflow

**Files:**
- Create: `web/src/api/workflows.ts`, `web/src/api/executions.ts`, `web/src/pages/WorkflowsPage.tsx`
- Test: `web/src/api/workflows.test.ts`

**Interfaces:**
- `listWorkflows(limit=100)`, `createWorkflow(input)`, `getWorkflow(id)`, `updateWorkflow(id,input)`, `deleteWorkflow(id)`.
- `startExecution(workflowId, idempotencyKey?)`, `retryExecution`, `cancelExecution`, `getExecution`, `listWorkflowExecutions`, `listExecutions`, `listLogs`.
- Trang: table + nút Chạy/Sửa/Xóa/Xem lịch sử, tạo mới; Chạy sinh `crypto.randomUUID()` và hiện message kèm link.

- [ ] **Step 1: Viết test fail** — mock fetch; assert URL/method/body của `listWorkflows`, `createWorkflow`, `startExecution` (header Idempotency-Key).
- [ ] **Step 2: Chạy, xác nhận FAIL** — FAIL.
- [ ] **Step 3: Implement** — API module mỏng dùng `apiFetch`; trang dùng `useQuery`/`useMutation`, invalidate `['workflows']`.
- [ ] **Step 4: Chạy, xác nhận PASS** — `npm --prefix web test` + `npm --prefix web run build` PASS.
- [ ] **Step 5: Commit** — `git commit -m "feat(web): workflow list and run actions"`.

### Task 10: Workflow editor

**Files:**
- Create: `web/src/pages/WorkflowEditorPage.tsx`, `web/src/components/workflow/StepCard.tsx`, `web/src/components/workflow/StepFields.tsx`, `web/src/components/workflow/JsonPreview.tsx`
- Create: `web/src/lib/step-defaults.ts`

**Interfaces:**
- Consumes: `toWorkflowPayload`, `toFormValues`, `validateWorkflowGraph`, `makeStepKey`.
- Produces: form `WorkflowFormValues`; route `/workflows/new` và `/workflows/:id`; submit gọi create/update.

- [ ] **Step 1: Implement form** — `Form.List name="steps"`; mỗi Card có badge "Bắt đầu" ở index 0; select loại bước; field theo loại; headers `Form.List`; nút thêm/xóa/lên/xuống.
- [ ] **Step 2: Auto-link** — khi thêm bước, nếu bước cuối không phải condition và `nextStepKey` trống → gán key mới; ngược lại để người dùng chọn.
- [ ] **Step 3: Submit** — chạy `validateWorkflowGraph`; nếu lỗi hiển thị Alert + không gửi; nếu 409 version conflict hiện thông báo tải lại; thành công điều hướng `/workflows/:id`.
- [ ] **Step 4: Kiểm chứng** — `npm --prefix web run build` PASS; smoke tay: tạo workflow 3 bước, sửa, lưu; thử graph lỗi thấy chặn.
- [ ] **Step 5: Commit** — `git commit -m "feat(web): visual workflow editor form"`.

### Task 11: Chi tiết workflow + lịch sử execution

**Files:**
- Create: `web/src/pages/WorkflowDetailPage.tsx`, `web/src/components/ExecutionTable.tsx`

**Interfaces:**
- Consumes: `getWorkflow`, `listWorkflowExecutions`, `startExecution`.
- Produces: bảng execution lọc status, nút tải thêm dùng `pagination.nextCursor`, link `/executions/:id`.

- [ ] **Step 1: Implement** — mô tả workflow + policy + nút chạy; `useInfiniteQuery` với cursor; filter reset query.
- [ ] **Step 2: Kiểm chứng** — build PASS; smoke: chạy workflow, thấy PENDING → RUNNING → SUCCEEDED sau refresh/polling.
- [ ] **Step 3: Commit** — `git commit -m "feat(web): workflow detail and execution history"`.

### Task 12: Chi tiết execution

**Files:**
- Create: `web/src/pages/ExecutionDetailPage.tsx`

**Interfaces:**
- Consumes: `getExecution` (`refetchInterval` 2s khi PENDING/RUNNING), `listLogs`, `retryExecution`, `cancelExecution`.
- Produces: Descriptions tổng quan, bảng steps (attempt, thời lượng, output JSON), log list; nút retry/cancel theo trạng thái, message lỗi 409 từ backend.

- [ ] **Step 1: Implement** — `JsonView` dùng `<pre>` với `JSON.stringify`; log hiển thị level/message/thời gian; nút hành động confirm.
- [ ] **Step 2: Kiểm chứng** — build PASS; smoke: retry execution FAILED, cancel execution chạy delay dài.
- [ ] **Step 3: Commit** — `git commit -m "feat(web): execution detail, logs and actions"`.

### Task 13: Trang secret

**Files:**
- Create: `web/src/pages/SecretsPage.tsx`, `web/src/api/secrets.ts`

**Interfaces:**
- `listSecrets()`, `createSecret({name,value})`, `deleteSecret(name)`.
- Trang bảng name/createdAt, modal thêm, xóa confirm; note "giá trị không hiển thị lại".

- [ ] **Step 1: Implement** — validate name regex `^[a-zA-Z0-9_-]+$` bằng AntD rule; value `Input.Password`.
- [ ] **Step 2: Kiểm chứng** — build PASS; smoke tạo/xóa; kiểm tra response không có value.
- [ ] **Step 3: Commit** — `git commit -m "feat(web): secrets management page"`.

### Task 14: Dashboard

**Files:**
- Create: `web/src/pages/DashboardPage.tsx`, `web/src/lib/dashboard.ts`, `web/src/lib/dashboard.test.ts`

**Interfaces:**
- Consumes: `listExecutions({limit:100})`, `listWorkflows(100)`.
- Produces:
  ```ts
  function summarize(executions: ExecutionSummary[], now: Date): {
    active: number; last24h: number; failed24h: number; recent: ExecutionSummary[];
  }
  ```

- [ ] **Step 1: Viết test fail** — `summarize` đếm đúng PENDING/RUNNING là active; chỉ tính 24h; failed 24h; recent lấy 20; danh sách rỗng trả 0.
- [ ] **Step 2: Chạy, xác nhận FAIL** — FAIL.
- [ ] **Step 3: Implement** — Statistic cards + Table recent + link; `refetchInterval: 10_000`.
- [ ] **Step 4: Chạy, xác nhận PASS** — PASS; build PASS.
- [ ] **Step 5: Commit** — `git commit -m "feat(web): dashboard overview"`.

### Task 15: CI, README, kiểm chứng cuối

**Files:**
- Modify: `.gitlab-ci.yml`, `README.md`, `docs/api/features.md` (nếu còn thiếu)

- [ ] **Step 1: CI** — thêm job `web` stage `check`: `npm --prefix web ci`, `npm --prefix web run build`, `npm --prefix web test`; cache `web/node_modules`. Hoặc chạy trong job `build-and-lint` hiện có; ưu tiên job riêng để log rõ.
- [ ] **Step 2: README** — thêm mục chạy FE (`npm --prefix web install`, `npm run dev:api`, `npm --prefix web run dev` → http://localhost:5173), biến `VITE_API_BASE_URL`, cấu trúc `web/`.
- [ ] **Step 3: Kiểm chứng toàn bộ** — `npm run build`, `npm run lint`, `npm test`, `npm --prefix web run build`, `npm --prefix web test` → tất cả PASS; chạy smoke local với PostgreSQL.
- [ ] **Step 4: Commit** — `git commit -m "chore: wire web app into CI and docs"`.
