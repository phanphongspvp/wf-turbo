# Web quản lý lịch cron & timezone — Implementation Plan

> Thực thi bằng skill `executing-plans`. Bước dùng checkbox `- [x]`.

**Goal:** Thêm UI xem/tạo/sửa/bật-tắt/xoá lịch cron và đổi timezone tài khoản trong `web/`.
**Design/ADR:** [design](./2026-12-20-web-schedule-ui-design.md), ADR-009
**Architecture:** Thêm hai module gọi API trong `web/src/api/` và component `ScheduleSection` dùng TanStack Query; gắn vào `WorkflowDetailPage`. Backend/API/schema giữ nguyên.

## Global Constraints

- Không sửa backend, Prisma schema hay migration.
- Lỗi hiển thị theo `ApiError.message`; 5xx không tự bịa thông tin.
- Không thêm dependency mới.
- Backend là source of truth; FE chỉ validate trường bắt buộc ở form.
- Không đưa secret/plaintext vào UI/log.

## Review Focus

- Form tạo lịch gửi `misfirePolicy` mặc định `RUN_ONCE` khi người dùng không đổi.
- Lỗi tạo lịch (400 cron sai / 422 quá 10 lịch) hiển thị message từ backend, không đóng modal.
- Bật/tắt gửi đúng giá trị đảo của dòng hiện tại, không gửi nhầm trạng thái cũ.
- Timezone tài khoản đổi thành công không tự ý sửa timezone của lịch đã tạo.
- Xoá lịch phải qua xác nhận (Popconfirm) trước khi gọi API.

---

### Task 1: API client `schedules` và `me` + types

**Files:**
- Modify: `web/src/api/types.ts`
- Create: `web/src/api/schedules.ts`
- Create: `web/src/api/me.ts`
- Test: `web/src/api/schedules.test.ts`, `web/src/api/me.test.ts`

**Interfaces:**
- Produces:
  ```ts
  type MisfirePolicy = 'SKIP' | 'RUN_ONCE';
  interface Schedule { id; workflowId; cronExpr; timezone; misfirePolicy: MisfirePolicy; isActive; nextRunAt; lastRunAt: string | null; createdAt; updatedAt }
  interface CreateScheduleInput { cronExpr: string; misfirePolicy?: MisfirePolicy }
  interface UpdateScheduleInput { cronExpr?: string; misfirePolicy?: MisfirePolicy; isActive?: boolean }
  interface Me { id: string; email: string; timezone: string }
  function listSchedules(workflowId: string): Promise<{ data: Schedule[] }>
  function createSchedule(workflowId: string, input: CreateScheduleInput): Promise<Schedule>
  function updateSchedule(scheduleId: string, input: UpdateScheduleInput): Promise<Schedule>
  function deleteSchedule(scheduleId: string): Promise<void>
  function getMe(): Promise<Me>
  function updateTimezone(timezone: string): Promise<Me>
  ```

- [x] **Step 1: Viết test fail** — mock `global.fetch` như `api.test.ts`; assert `listSchedules('wf-1')` GET `/api/v1/workflows/wf-1/schedules`; `createSchedule` POST JSON `/api/v1/workflows/wf-1/schedules` với body `{ cronExpr, misfirePolicy }`; `updateSchedule('s1', { isActive: false })` PATCH `/api/v1/schedules/s1`; `deleteSchedule('s1')` DELETE; `getMe()` GET `/api/v1/me`; `updateTimezone('Asia/Ho_Chi_Minh')` PATCH `/api/v1/me` body `{ timezone }`.
- [x] **Step 2: Chạy, xác nhận FAIL** — `npm --prefix web test -- src/api/schedules.test.ts src/api/me.test.ts` → FAIL vì chưa có module/hàm.
- [x] **Step 3: Implement** — thêm types vào `types.ts`; viết `schedules.ts`, `me.ts` dùng `apiFetch`.
- [x] **Step 4: Chạy, xác nhận PASS** — `npm --prefix web test -- src/api/schedules.test.ts src/api/me.test.ts` → PASS; `npm --prefix web run build` → PASS.
- [x] **Step 5: Commit** — `git commit -m "feat(web): add schedule and account timezone API clients"`.

### Task 2: Component `ScheduleSection` + gắn vào `WorkflowDetailPage`

**Files:**
- Create: `web/src/components/ScheduleSection.tsx`
- Modify: `web/src/pages/WorkflowDetailPage.tsx`
- Test: `web/src/components/ScheduleSection.test.tsx`

**Interfaces:**
- Consumes: các hàm từ Task 1.
- Produces: `ScheduleSection({ workflowId: string })` render card lịch cron + timezone.

- [x] **Step 1: Viết test fail** — mock `../api/schedules` và `../api/me`; render `ScheduleSection` trong `QueryClientProvider` + `AntApp`:
  - có sẵn 1 lịch → thấy cron, policy, timezone, trạng thái, `nextRunAt`.
  - bấm "Thêm lịch", nhập cron, bấm "Lưu" (mặc định policy `RUN_ONCE`) → `createSchedule` được gọi với `{ cronExpr, misfirePolicy: 'RUN_ONCE' }`; lỗi `ApiError('Cron phải đúng 5 trường...')` hiển thị message và modal không lỗi crash.
  - bấm "Sửa" → đổi cron → gửi `updateSchedule(id, { cronExpr, misfirePolicy })`.
  - bấm switch bật/tắt → gửi `updateSchedule(id, { isActive: <giá trị mới> })`.
  - bấm "Xóa" + xác nhận → gọi `deleteSchedule(id)`.
  - đổi timezone từ `getMe()` rồi bấm "Lưu timezone" → gọi `updateTimezone('Asia/Ho_Chi_Minh')`.
- [x] **Step 2: Chạy, xác nhận FAIL** — `npm --prefix web test -- src/components/ScheduleSection.test.tsx` → FAIL vì chưa có component.
- [x] **Step 3: Implement** — component dùng `useQuery`/`useMutation`, Table + Modal + Form + Switch + Popconfirm hiển thị lỗi `ApiError.message`; gắn `<ScheduleSection workflowId={...} />` vào `WorkflowDetailPage`.
- [x] **Step 4: Chạy, xác nhận PASS** — `npm --prefix web test -- src/components/ScheduleSection.test.tsx` → PASS; `npm --prefix web run build` → PASS.
- [x] **Step 5: Commit** — `git commit -m "feat(web): manage workflow schedules and account timezone"`.

### Task 3: Tài liệu & kiểm chứng toàn bộ

**Files:**
- Modify: `README.md` (mô tả web có quản lý lịch cron/timezone)
- Modify: `docs/plans/2026-12-15-scheduler-design.md` không sửa (append-only); ghi chú trong plan này.

- [x] **Step 1:** Cập nhật README phần Web app.
- [x] **Step 2:** Chạy `npm run build`, `npm run lint`, `npm run debt:check`, `npm run techdebt:check`, `npm test`, `npm run test:web` → tất cả PASS.
- [x] **Step 3:** Commit `docs: mention schedule UI in web app`.

## Review fixes (2026-12-20)

- Hiển thị lỗi `GET /me`; bỏ fallback `UTC` gây hiểu nhầm khi chưa tải được timezone.
- Timezone tài khoản dùng Select IANA (`Intl.supportedValuesOf('timeZone')`) đúng design.
- Lỗi validation hiển thị thêm `details[].reason` (lý do cron sai).
- Sửa lịch không đổi field → disable nút Lưu; chặn Hủy/Esc/mask khi đang lưu.
- Thêm `aria-label` cho Switch và nút Sửa/Xóa theo từng dòng.
- Bổ sung test: lỗi `GET /me`, lỗi validation có details, sửa không đổi, xoá chưa gọi API trước xác nhận; test API assert method GET.

## Bổ sung 2026-12-20: Cron builder

- [x] Helper `web/src/lib/cron-builder.ts`: `buildCron`, `parseCron`, `describeCron`, draft mặc định; test roundtrip các kiểu + cron phức tạp → Nâng cao.
- [x] Modal thay ô cron bằng Select kiểu lặp + trường số/thứ/ngày; preview mô tả + cron; giữ timezone/misfire/lỗi backend.
- [x] Sửa lịch parse về form; cron không parse được mở Nâng cao giữ nguyên.
- [x] Test component: tạo Mỗi N phút, Hằng ngày 08:00, lỗi backend, sửa giờ, Nâng cao, cron phức tạp, bật/tắt, xoá, không đổi, timezone.

## Review round 2 (cron builder) — đã xử lý

- Giữ nguyên cron tùy chỉnh khi đổi mode qua lại (chỉ tự điền Nâng cao từ builder khi chưa từng sửa Nâng cao).
- So sánh cron tương đương sau chuẩn hóa để không bật Lưu/không gửi PATCH cron khi không đổi hành vi.
- Xóa lỗi backend (`save.reset`) khi người dùng sửa form.
- Preview tuần rỗng hiển thị “Hằng tuần (chưa chọn thứ)” thay vì chuỗi dị dạng.
- Bổ sung test: Chủ nhật, đổi mode qua lại giữ cron, chuẩn hóa `*/1`, revert thì disable Lưu, lỗi backend tự xóa, các mode giờ/giờ-N/tháng, giá trị ngoài miền.
