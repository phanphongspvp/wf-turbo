# Phase 3 — Bài 1: Core Workflow Application

Mục tiêu của Phase 3: từ schema/API của Phase 2 dựng được một hệ thống **tạo workflow bằng JSON, chạy thủ công, xem trạng thái và kết quả từng bước**. Chưa có Scheduler, chưa có Redis — chỉ API + PostgreSQL + một Worker.

## 1. Ba loại node và hợp đồng dữ liệu

| Node | `config` | Điểm rẽ nhánh | Ghi chú |
|---|---|---|---|
| `http` | `method`, `url`, `headers?`, `body?`, `timeoutMs` (100–30.000ms, mặc định 5s) | `nextStepKey` | Chỉ 2xx là thành công (xem Phase 5) |
| `condition` | `field`, `operator` (`eq/neq/gt/lt/contains`), `value` | `onTrueStepKey` / `onFalseStepKey` | `field` là dot-path trong context, vd `steps.check_http.status` |
| `delay` | `durationMs` (100–60.000ms) | `nextStepKey` | Chờ có thể bị cắt ngang bởi `AbortSignal` |

Workflow definition là một mảng `steps` có thứ tự. Bước đầu tiên luôn là `steps[0]`; các bước sau đi theo con trỏ `stepKey`, **không** chạy tuần tự theo `position`. `position` chỉ để hiển thị/sắp xếp.

## 2. Validate bằng Zod — hai lớp

- **Schema từng node:** `src/modules/workflow/workflow.schema.ts` dùng `z.discriminatedUnion('type', ...)`, mỗi `config` là `.strict()` để gõ sai field là bị từ chối, không bị bỏ qua im lặng.
- **Schema toàn workflow:** `name` ≤ 150, `steps` từ 1 đến **100** phần tử (khớp `MAX_STEPS_PER_RUN` của runner), `concurrencyPolicy` mặc định `FORBID`.
- **`superRefine` kiểm tra graph** (đây là phần dễ bỏ sót nhất):
  - `stepKey` trùng lặp;
  - đích trỏ tới không tồn tại, hoặc tự trỏ vào chính nó;
  - **chu trình** — DFS 3 màu (`findCycle`), báo chuỗi `A → B → A`;
  - **bước không tới được** từ `steps[0]` — BFS (`findUnreachableKeys`).

Validate graph lúc **ghi** (create/update) rẻ hơn nhiều so với phát hiện lúc chạy. Runner vẫn phòng thủ lần hai: nếu `nextStepKey` không có trong snapshot thì dừng và ghi lỗi `retryable: false`.

## 3. Snapshot và versioning

- `workflows.version` tăng 1 mỗi lần `PUT`; service xóa toàn bộ `workflow_steps` rồi tạo lại trong **một transaction**, có optimistic lock theo `version` (2 tab sửa cùng lúc → `409 WORKFLOW_VERSION_CONFLICT`).
- Lúc trigger, `ExecutionUseCases.startExecution` chụp `WorkflowSnapshot` (`workflowId`, `userId`, `name`, `version`, `steps`) vào `executions.workflow_snapshot` (`src/modules/execution/application/execution.use-cases.ts`).
- Nhờ vậy sửa workflow **không** ảnh hưởng execution đang chạy; retry cũng dùng lại đúng snapshot gốc, không lấy bản mới nhất.
- Hệ quả: snapshot là dữ liệu lịch sử, không được sửa; đổi schema snapshot phải tính tương thích ngược.

## 4. Execution state machine

```text
PENDING ──claim──> RUNNING ──> SUCCEEDED
   │                  ├──────> FAILED ──retryable──> PENDING (backoff)
   └──cancel──────────┴──────> CANCELLED
```

- Business rule nằm ở `src/modules/execution/domain/execution-state.ts`: `canRetryExecution` chỉ cho `FAILED`, `canCancelExecution` cho `PENDING|RUNNING`.
- **State machine thật nằm trong `WHERE` của SQL**, không phải trong `if`: claim chỉ lấy `status = 'PENDING'`; `markFinished` chỉ ghi khi `status = 'RUNNING' AND lock_version = $x`; cancel chỉ khi còn `PENDING/RUNNING`. Nhờ đó hai tiến trình không ghi đè nhau.
- Chỉ **Worker** được đổi `PENDING → RUNNING`. API tạo execution luôn để `PENDING` và trả `202 Accepted` kèm `statusUrl`.

## 5. Ownership và lỗi

- Mọi endpoint execution đều đi qua `workflowProvider.getDefinition(workflowId, userId)` hoặc `assertOwnership` trước khi đọc/ghi (`src/modules/execution/application/execution.use-cases.ts`). Workflow của người khác → `NotFoundError` → **404**, không phải 403, để không lộ sự tồn tại của tài nguyên.
- `startExecution` kiểm tra ownership **trước** khi tra `Idempotency-Key`, tránh rò rỉ execution qua key đoán được.
- Retry/cancel cũng kiểm tra ownership trên `workflowId` của execution gốc.

## 6. Kiểm chứng

- **Unit test domain:** `workflow-runner.test.ts` (thứ tự hook, rẽ nhánh, lỗi, abort, giới hạn 100 bước), `condition-evaluator.test.ts`, `workflow.schema.test.ts` (trùng key, chu trình, unreachable).
- **Integration test PostgreSQL thật:** `src/entrypoints/v1-flow.integration.test.ts` (register → tạo workflow → chạy async 202 → worker xử lý → retry bị 409), `v1-hardening.integration.test.ts`, `concurrency-policy.integration.test.ts`.
- Test dùng DB thật thay vì mock Prisma vì phần lớn rủi ro nằm ở SQL/index/transaction, mock sẽ bỏ qua đúng chỗ dễ sai.

## 7. Đánh đổi và câu hỏi mở

| Quyết định | Được | Mất |
|---|---|---|
| Validate graph bằng Zod `superRefine` | Một nơi, chạy trước khi ghi DB | Không dùng lại được cho definition cũ đã nằm trong DB |
| Snapshot toàn bộ definition | Execution bất biến, retry tái lập được | Tốn dung lượng, snapshot cũ khó migrate |
| Chỉ một nhánh condition mỗi lần chạy | Đơn giản, đúng nhu cầu V1 | Không mô hình hóa được fan-out song song (Phase 4A) |

Câu hỏi mở: có nên cho phép nhiều bước bắt đầu (`startStepKeys`) thay vì luôn `steps[0]`? Có cần giới hạn số bước theo **số bước đã chạy** thay vì số phần tử definition? Snapshot có nên lưu cả `concurrencyPolicy` (hiện là cột riêng) để một bản ghi là đủ?

## Ghi nhớ nhanh

- [ ] `steps[0]` là điểm bắt đầu; đi theo `stepKey`, không theo thứ tự mảng.
- [ ] Graph validation gồm: trùng key, đích không tồn tại, self-loop, chu trình, unreachable.
- [ ] Snapshot lúc trigger; sửa workflow không ảnh hưởng execution đang chạy.
- [ ] API chỉ tạo `PENDING` + `202`; Worker mới đổi `RUNNING`.
- [ ] Ownership sai trả 404; state machine nằm trong điều kiện SQL.

## Thuật ngữ

`Workflow Definition` · `Node` · `Discriminated Union` · `Graph Validation` · `DAG` · `Snapshot` · `State Machine` · `Optimistic Lock` · `202 Accepted` · `Integration Test`
