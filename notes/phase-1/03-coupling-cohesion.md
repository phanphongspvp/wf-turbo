# Phase 1 — Bài 3: Coupling & Cohesion

> **Mục tiêu: Low Coupling, High Cohesion**
> Giữa các module thì phụ thuộc lỏng; bên trong mỗi module thì gắn kết chặt.

---

## 1. Cohesion (tính gắn kết)

Cohesion đo xem **những thứ nằm trong cùng một module có thật sự thuộc về nhau không**.

- ✅ Cao: `execution/` chứa Execution, trạng thái, retry policy, các bước chuyển trạng thái. Tất cả cùng một mục đích.
- ❌ Thấp: `utils.ts` chứa `formatDate`, `sendEmail`, `validateCron`, `hashPassword`. Nằm chung chỉ vì "không biết để đâu".

**Dấu hiệu cohesion thấp:** tên mơ hồ (`common`, `utils`, `manager`, `misc`); sửa một tính năng mà phải sửa rải rác nhiều module; một module có nhiều lý do để thay đổi (Single Responsibility Principle).

### `shared/` khi nào chấp nhận được?
- ✅ Chỉ chứa **hạ tầng kỹ thuật, không mang nghiệp vụ**: DB client, logger, error base class, config.
- ❌ Bắt đầu thành vấn đề khi:
  - Chứa **khái niệm nghiệp vụ** (`shared/workflow-helpers.ts`, `shared/execution-status.ts`). Code này thuộc về module sở hữu khái niệm đó.
  - Code chỉ được **2 module** dùng nhưng vẫn bị đẩy vào `shared/` "cho tiện".
  - Thành "bãi rác": mọi thứ không biết để đâu đều đưa vào đây.
- Đổi tên `shared` thành `common` **không giải quyết gì**. Thứ quan trọng là **nội dung bên trong**, không phải tên thư mục.

---

## 2. Coupling (mức độ phụ thuộc)

Coupling đo xem **module A cần biết bao nhiêu về module B**.

| Mức (tệ → tốt) | Ví dụ | Đánh giá |
|---|---|---|
| Content / DB coupling | Execution query thẳng bảng `workflow_steps` | ❌ Tệ nhất |
| Common coupling | Các module cùng sửa biến global / config dùng chung | ❌ |
| Control coupling | `get(id, { forExecution: true })`: A điều khiển logic của B bằng cờ | ⚠️ |
| Data coupling | `getDefinition(id)` trả về DTO | ✅ |
| Event coupling | Execution phát `execution.failed`, Notification tự lắng nghe | ✅ Lỏng nhất |

### Sửa control coupling
```ts
// ⚠️ Bên gọi nói cho bên được gọi biết "mình định dùng để làm gì"
workflowService.get(id, { includeSteps: true, forExecution: true });

// ✅ Tách thành các method có tên rõ ý định
workflowService.getDefinition(id); // cho Execution: các bước + cấu hình cần để chạy
workflowService.getForEdit(id);    // cho UI: đầy đủ metadata để chỉnh sửa
```
- Cờ đáng ngại nhất là `forExecution`, vì nó **thay đổi hành vi** bên trong B theo bên gọi.
- `includeSteps` chỉ chọn dữ liệu trả về nên ít nguy hiểm hơn. Tuy vậy, tách thành method riêng vẫn rõ ràng hơn.
- Quy tắc: **một cờ boolean làm thay đổi hành vi thì nên tách thành hai hàm.**

---

## 3. Gọi trực tiếp hay dùng event?

```ts
// Gọi trực tiếp — Execution phải biết mọi bên liên quan
await notificationService.sendAlert(...);
await webhookService.call(...);

// Event — Execution không biết ai lắng nghe
events.emit('execution.failed', { executionId, workflowId, error });
events.on('execution.failed', (e) => sendAlert(e)); // trong notification/
```

| Gọi trực tiếp khi | Dùng event khi |
|---|---|
| Cần kết quả **ngay** (lấy định nghĩa workflow) | Bên phát không cần biết ai phản ứng |
| Là bước cốt lõi, **source of truth** | Là phản ứng phụ, có thể suy ra lại từ source of truth |
| Nằm trong **cùng module** | Đi **xuyên module** |

**Cái giá của event:** luồng khó đọc hơn (phải tìm ai lắng nghe); event in-memory có thể **mất khi crash** (lại là dual write, giải bằng Outbox + Reconciler); không dùng được khi cần kết quả trả về.

### Ví dụ: Execution thất bại
| Việc | Cách | Lý do |
|---|---|---|
| (a) Cập nhật `FAILED` | **Trực tiếp** | Đây là **source of truth**; mọi thứ khác dựa vào nó |
| (b) Gửi alert | **Event** | Phản ứng phụ, thuộc module khác (Notification) |
| (c) Lên lịch retry | **Trực tiếp, trong module Execution** | Retry policy thuộc domain Execution (cohesion). Event chủ yếu dùng để đi xuyên module |

> **Ý tưởng chính:** (b) và (c) đều **suy ra lại được từ (a)**. Nếu event bị mất, Reconciler đọc trạng thái `FAILED` trong DB để làm lại.

### Ví dụ: Schedule đến hạn
- Gọi trực tiếp `executionService.start(workflowId, { scheduleId, scheduledAt })`.
  - Tạo Execution là luồng **cốt lõi**, cần chắc chắn đã ghi vào DB.
  - Schedule → Execution là phụ thuộc **một chiều** nên chấp nhận được.
- Rủi ro **ghi DB lỗi**: không quá nguy hiểm. Lịch vẫn còn đến hạn nên tick sau Scheduler sẽ thử lại.
- Rủi ro **thật sự là chạy trùng**: `start()` thành công nhưng Scheduler crash trước khi cập nhật `next_run_at`, nên tick sau gọi `start()` lần nữa.
  - Giải pháp: **unique constraint `(schedule_id, scheduled_at)`** (Bài 1), hoặc cập nhật `next_run_at` và tạo Execution **trong cùng một transaction**.

---

## 4. Phụ thuộc vòng (circular dependency)

```text
Workflow ──▶ Execution  ("xóa workflow → hủy các execution đang chạy")
Execution ──▶ Workflow  ("cần định nghĩa workflow để chạy")
```
Cách phá vòng:
1. **Event:** Workflow phát `workflow.deleted`, Execution lắng nghe và tự hủy.
2. Dời logic lên một module **cấp cao hơn** để điều phối.
3. Xem lại ranh giới: có khi hai module nên gộp thành một.

---

## 5. Ghi nhớ nhanh

- [ ] Low coupling giữa các module, high cohesion bên trong module.
- [ ] `shared/` chỉ chứa hạ tầng kỹ thuật, không chứa nghiệp vụ.
- [ ] Cờ boolean làm thay đổi hành vi là control coupling, nên tách thành nhiều method.
- [ ] Source of truth gọi trực tiếp; phản ứng phụ xuyên module dùng event.
- [ ] Phản ứng phụ phải suy ra lại được từ source of truth (Reconciler).
- [ ] Gọi lại nhiều lần thì phải chống chạy trùng (unique constraint / transaction).
- [ ] Không để có phụ thuộc vòng.

## Thuật ngữ

`Coupling` · `Cohesion` · `Single Responsibility Principle` · `Control coupling` · `Data coupling` · `Event-driven` · `Source of truth` · `Circular dependency`
